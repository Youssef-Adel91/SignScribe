#!/usr/bin/env python3
"""Repeated-measures ANOVA on the study exports (two techniques: hand pointing vs eye pointing, or camera vs keyboard).

    python ml/analysis/anova_report.py --dir exports/ --out docs/RESULTS.md

Reads the same CSV files as study_report.py. Two folder layouts are accepted:
  * one folder per session (exports/P01/, exports/P02/ ...): the folder name becomes the participant id,
    so five laptops that all called their participant "0" do not collide;
  * one flat folder: the participant column of the files is used.

For every dependent measure (time per task, errors, attempts, the survey dimensions, SUS):
  1. one-way repeated-measures ANOVA, factor technique (2 levels), within subjects;
  2. mixed ANOVA: technique (within) x order (which technique came first, between subjects), which shows
     the order effect and whether the technique effect depends on the order.
F, degrees of freedom, p and partial eta squared are reported. With two levels F = t^2 of the paired t-test;
the script computes both and stops if they disagree. Sphericity is not checked: it only matters when a
within factor has three or more levels. Pure Python (no scipy needed); the F distribution comes from the
regularised incomplete beta function below and is cross-checked against scipy in the tests.
"""
from __future__ import annotations

import argparse
import csv
import math
import statistics
import sys
from collections import defaultdict
from pathlib import Path

def modes_of(trials):
    """the two techniques of these sessions: the second one is the eye pointer (/?study=1&second=eyes) or the keyboard"""
    seen = {t["mode"] for t in trials}
    if {"eyes", "keyboard"} <= seen:
        raise SystemExit("error: some sessions used the keyboard and some the eye pointer as the second technique. They are two "
                         "different studies: keep them in different folders.")
    return ("camera", "eyes") if "eyes" in seen else ("camera", "keyboard")


TITLE = {"keyboard": "camera hand signs vs keyboard and mouse", "eyes": "hand pointing vs eye pointing"}
LIMIT_S = 180  # the facilitator's limit (docs/STUDY_SCRIPT.md): a task given up counts as at least this long
TASK_MEASURES = [("time per task (s)", "seconds"), ("errors per task", "errors"), ("attempts per task", "attempts"), ("tasks done correctly (0-1)", "success")]
SURVEY_MEASURES = [("satisfaction (1-5)", "satisfaction"), ("engagement (1-5)", "engagement"), ("usability (1-5)", "usability"), ("SUS (0-100)", "sus")]


# ---------------------------------------------------------------- distributions
def _betacf(a, b, x, max_iter=300, eps=3e-16):
    """continued fraction for the incomplete beta function (Numerical Recipes, 6.4)"""
    qab, qap, qam = a + b, a + 1, a - 1
    c, d = 1.0, 1 - qab * x / qap
    d = 1 / (d if abs(d) > 1e-300 else 1e-300)
    h = d
    for m in range(1, max_iter + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1 + aa * d
        d = 1 / (d if abs(d) > 1e-300 else 1e-300)
        c = 1 + aa / c if abs(c) > 1e-300 else 1 + aa / 1e-300
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1 + aa * d
        d = 1 / (d if abs(d) > 1e-300 else 1e-300)
        c = 1 + aa / c if abs(c) > 1e-300 else 1 + aa / 1e-300
        delta = d * c
        h *= delta
        if abs(delta - 1) < eps:
            break
    return h


def betainc(a, b, x):
    """regularised incomplete beta I_x(a, b)"""
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    lbeta = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1 - x)
    if x < (a + 1) / (a + b + 2):
        return math.exp(lbeta) * _betacf(a, b, x) / a
    return 1 - math.exp(lbeta) * _betacf(b, a, 1 - x) / b


def f_sf(f, df1, df2):
    """P(F >= f) for an F(df1, df2) variable"""
    if f is None or math.isnan(f):
        return float("nan")
    if f <= 0:
        return 1.0
    return betainc(df2 / 2, df1 / 2, df2 / (df2 + df1 * f))


# ---------------------------------------------------------------- ANOVA
def rm_anova(data):
    """One-way repeated-measures ANOVA.

    data: list of rows, one per subject, each a list of k values (one per condition).
    Returns dict with ss_cond, ss_subj, ss_err, ss_total, df_cond, df_err, ms_cond, ms_err, F, p, eta_p2.
    """
    n, k = len(data), len(data[0])
    grand = sum(map(sum, data)) / (n * k)
    cond_means = [sum(r[j] for r in data) / n for j in range(k)]
    subj_means = [sum(r) / k for r in data]
    ss_total = sum((v - grand) ** 2 for r in data for v in r)
    ss_cond = n * sum((m - grand) ** 2 for m in cond_means)
    ss_subj = k * sum((m - grand) ** 2 for m in subj_means)
    ss_err = ss_total - ss_cond - ss_subj
    df_cond, df_subj, df_err = k - 1, n - 1, (k - 1) * (n - 1)
    ms_cond, ms_err = ss_cond / df_cond, (ss_err / df_err if df_err else float("nan"))
    F = ms_cond / ms_err if ms_err and ms_err > 1e-12 else float("nan")
    return {
        "n": n, "ss_cond": ss_cond, "ss_subj": ss_subj, "ss_err": ss_err, "ss_total": ss_total,
        "df_cond": df_cond, "df_subj": df_subj, "df_err": df_err, "ms_cond": ms_cond, "ms_err": ms_err,
        "F": F, "p": f_sf(F, df_cond, df_err), "eta_p2": ss_cond / (ss_cond + ss_err) if ss_cond + ss_err else float("nan"),
    }


def mixed_anova(data, groups):
    """Two-way mixed ANOVA: one within factor (the columns of data) x one between factor (groups).

    data: one row per subject (k within levels); groups: the between-level of each subject.
    Returns dict with rows 'between', 'within', 'interaction', each with ss, df, F, p, eta_p2,
    plus the two error terms.
    """
    n, k = len(data), len(data[0])
    levels = sorted(set(groups))
    g = len(levels)
    grand = sum(map(sum, data)) / (n * k)
    subj_means = [sum(r) / k for r in data]
    ss_total = sum((v - grand) ** 2 for r in data for v in r)
    ss_subjects = k * sum((m - grand) ** 2 for m in subj_means)
    by = {lv: [i for i, x in enumerate(groups) if x == lv] for lv in levels}
    group_mean = {lv: sum(subj_means[i] for i in idx) / len(idx) for lv, idx in by.items()}
    ss_between = k * sum(len(idx) * (group_mean[lv] - grand) ** 2 for lv, idx in by.items())
    ss_err_between = ss_subjects - ss_between
    cond_means = [sum(r[j] for r in data) / n for j in range(k)]
    ss_within_factor = n * sum((m - grand) ** 2 for m in cond_means)
    cell = {(lv, j): sum(data[i][j] for i in idx) / len(idx) for lv, idx in by.items() for j in range(k)}
    ss_cells = sum(len(by[lv]) * (cell[(lv, j)] - grand) ** 2 for lv in levels for j in range(k))
    ss_inter = ss_cells - ss_between - ss_within_factor
    ss_err_within = ss_total - ss_subjects - ss_within_factor - ss_inter
    df_between, df_err_between = g - 1, n - g
    df_within, df_inter, df_err_within = k - 1, (k - 1) * (g - 1), (k - 1) * (n - g)

    def row(ss, df, ss_err, df_err):
        ms_err = ss_err / df_err if df_err else float("nan")
        F = (ss / df) / ms_err if df and ms_err and ms_err > 1e-12 else float("nan")
        return {"ss": ss, "df": df, "df_err": df_err, "F": F, "p": f_sf(F, df, df_err),
                "eta_p2": ss / (ss + ss_err) if ss + ss_err else float("nan")}

    return {
        "between": row(ss_between, df_between, ss_err_between, df_err_between),
        "within": row(ss_within_factor, df_within, ss_err_within, df_err_within),
        "interaction": row(ss_inter, df_inter, ss_err_within, df_err_within),
        "ss_err_between": ss_err_between, "ss_err_within": ss_err_within, "groups": {lv: len(idx) for lv, idx in by.items()},
    }


def paired_t(x, y):
    d = [a - b for a, b in zip(x, y)]
    n = len(d)
    sd = statistics.stdev(d) if n > 1 else 0.0
    if sd == 0:
        return float("nan")
    return statistics.mean(d) / (sd / math.sqrt(n))


# ---------------------------------------------------------------- reading
def read_csv(path: Path):
    with path.open(newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def read_all(folder: Path, stem: str):
    """the rows of every signscribe-<stem>-*.csv in the folder"""
    return [r for p in sorted(folder.glob(f"signscribe-{stem}*.csv")) for r in read_csv(p)]


def from_test_browser(dir_: Path) -> bool:
    """True when a session was recorded by the automatic checks (headless browser): test data, not a person"""
    return any("Headless" in p.read_text(encoding="utf-8") for p in dir_.rglob("signscribe-session*.csv"))


def own_rows(folder: Path, trials, scores):
    """The app keeps every session in the browser, so the second export of a laptop also holds the first person's rows.
    A folder is ONE person: with several participant numbers in it, keep the number of the folder (P02 -> 2) or stop."""
    numbers = {r["participant"] for r in trials}
    if len(numbers) > 1:
        digits = "".join(ch for ch in folder.name if ch.isdigit())
        mine = next((n for n in numbers if digits and n.isdigit() and int(n) == int(digits)), None)
        if mine is None:
            raise SystemExit(f"error: {folder} holds participants {', '.join(sorted(numbers))} and none of them matches the folder name. "
                             "Name the folder after the number typed in the study console (P02 for participant 2).")
        trials = [r for r in trials if r["participant"] == mine]
        scores = [r for r in scores if r["participant"] == mine]
    for r in trials + scores:
        r["participant"] = folder.name
    return trials, scores


def load(dir_: Path):
    """returns (trials, scores, sources) from a flat folder or a folder of P01..P05 subfolders"""
    subs = sorted(d for d in dir_.iterdir() if d.is_dir()) if dir_.is_dir() else []
    trials, scores, sources = [], [], []
    if subs and any(d.glob("signscribe-trials*.csv") for d in subs):
        for d in subs:
            t, sc = own_rows(d, read_all(d, "trials"), read_all(d, "scores"))
            if t:
                trials += t
                scores += sc
                sources.append(d.name)
    else:
        trials, scores, sources = read_all(dir_, "trials"), read_all(dir_, "scores"), [dir_.name]
    # the same participant exported twice gives the same trial twice: keep one copy
    seen, unique = set(), []
    for t in trials:
        key = (t["participant"], t["block"], t["task"], t.get("started_at", ""))
        if key not in seen:
            seen.add(key)
            unique.append(t)
    return unique, scores, sources


def fnum(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def per_participant(trials):
    out = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    first = {}
    for t in trials:
        p, m = t["participant"], t["mode"]
        secs = float(t["duration_ms"]) / 1000
        # giving up after 20 s is not a fast task: without this rule the technique people give up on would look quicker
        out[p][m]["seconds"].append(max(secs, LIMIT_S) if t.get("ended_by") == "gaveup" else secs)
        out[p][m]["success"].append(1.0 if t.get("success") == "true" else 0.0)
        out[p][m]["errors"].append(float(t["errors"]))
        out[p][m]["attempts"].append(float(t["attempts"]))
        if str(t["block"]) == "0":
            first[p] = m
    return out, first


# ---------------------------------------------------------------- report
def fmt_p(p):
    if p is None or math.isnan(p):
        return "n/a"
    return "< .001" if p < 0.001 else f"{p:.3f}"


def fmt(v, d=2):
    return "n/a" if v is None or (isinstance(v, float) and math.isnan(v)) else f"{v:.{d}f}"


def analyse(label, rows, firsts, out, tables):
    """rows: [(participant, camera, keyboard)]"""
    if len(rows) < 2:
        out.append(f"| {label} | {len(rows)} | n/a | n/a | n/a | n/a | n/a | n/a |")
        return
    data = [[c, k] for _, c, k in rows]
    a = rm_anova(data)
    t = paired_t([c for _, c, _ in rows], [k for _, _, k in rows])
    if not math.isnan(a["F"]) and not math.isnan(t):
        assert math.isclose(a["F"], t * t, rel_tol=1e-9, abs_tol=1e-9), f"{label}: F {a['F']} != t^2 {t * t}"
    cm = statistics.mean(c for _, c, _ in rows)
    km = statistics.mean(k for _, _, k in rows)
    out.append(f"| {label} | {a['n']} | {cm:.2f} | {km:.2f} | F({a['df_cond']}, {a['df_err']}) = {fmt(a['F'])} | {fmt_p(a['p'])} | {fmt(a['eta_p2'])} | {fmt(t)} |")
    groups = [firsts.get(p, "?") for p, _, _ in rows]
    if len(set(groups)) == 2 and min(groups.count(x) for x in set(groups)) >= 1 and len(rows) >= 3:
        m = mixed_anova(data, groups)
        tables.append((label, m, rows, groups))
    else:
        tables.append((label, None, rows, groups))


def svg_slopes(title, rows, path: Path, names=("camera", "keyboard")):
    """one line per participant from the first to the second technique: shows every data point, not only a mean"""
    W, H, L, R, T, B = 360, 260, 60, 30, 40, 40
    vals = [v for _, c, k in rows for v in (c, k)]
    lo, hi = min(vals), max(vals)
    if hi == lo:
        hi = lo + 1
    pad = (hi - lo) * 0.1
    lo, hi = lo - pad, hi + pad
    y = lambda v: T + (H - T - B) * (1 - (v - lo) / (hi - lo))
    x0, x1 = L + 40, W - R - 40
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Inter, Arial, sans-serif" font-size="12">',
             '<rect width="100%" height="100%" fill="#ffffff"/>',
             f'<text x="{W / 2}" y="20" text-anchor="middle" font-weight="600" fill="#0f172a">{title}</text>',
             f'<line x1="{L}" y1="{T}" x2="{L}" y2="{H - B}" stroke="#cbd5e1"/>']
    for i in range(5):
        v = lo + (hi - lo) * i / 4
        parts.append(f'<text x="{L - 6}" y="{y(v) + 4:.1f}" text-anchor="end" fill="#64748b">{v:.1f}</text>')
        parts.append(f'<line x1="{L}" y1="{y(v):.1f}" x2="{W - R}" y2="{y(v):.1f}" stroke="#f1f5f9"/>')
    for p, c, k in rows:
        parts.append(f'<line x1="{x0}" y1="{y(c):.1f}" x2="{x1}" y2="{y(k):.1f}" stroke="#94a3b8" stroke-width="1.5"/>')
        parts.append(f'<circle cx="{x0}" cy="{y(c):.1f}" r="4" fill="#0f766e"/><circle cx="{x1}" cy="{y(k):.1f}" r="4" fill="#7c3aed"/>')
        parts.append(f'<text x="{x1 + 8}" y="{y(k) + 4:.1f}" fill="#64748b" font-size="10">{p}</text>')
    cm = statistics.mean(c for _, c, _ in rows)
    km = statistics.mean(k for _, _, k in rows)
    parts.append(f'<line x1="{x0}" y1="{y(cm):.1f}" x2="{x1}" y2="{y(km):.1f}" stroke="#0f172a" stroke-width="3"/>')
    parts.append(f'<text x="{x0}" y="{H - 15}" text-anchor="middle" fill="#0f766e">{names[0]}</text>')
    parts.append(f'<text x="{x1}" y="{H - 15}" text-anchor="middle" fill="#7c3aed">{names[1]}</text>')
    parts.append("</svg>")
    path.write_text("\n".join(parts), encoding="utf-8")


def build_report(dir_: Path, fig_dir: Path | None = None, fig_rel: str = "results", team=()) -> str:
    trials, scores, sources = load(dir_)
    MODES = modes_of(trials)
    second = MODES[1]
    names = ("hand", "eyes") if second == "eyes" else MODES
    name = lambda m: dict(zip(MODES, names)).get(m, m)
    out = [f"# Results: repeated-measures ANOVA, {TITLE[second]}", "",
           "Generated by `python ml/analysis/anova_report.py`. Do not edit by hand: change the exports or the script and run it again.", ""]
    if not trials:
        return "\n".join(out + ["No trials found. Put each session's exported CSV files in its own folder (P01, P02 ...) and run again."]) + "\n"
    pp, firsts = per_participant(trials)
    complete = sorted(p for p in pp if all(pp[p][m]["seconds"] for m in MODES))
    left_out = sorted(set(pp) - set(complete))
    out += [f"- sources read: {', '.join(sources)}",
            f"- participants with both techniques: **{len(complete)}**" + (f"; left out (a technique is missing): {', '.join(left_out)}" if left_out else ""),
            f"- order: " + ", ".join(f"{name(m)} first: {sum(1 for p in complete if firsts.get(p) == m)}" for m in MODES), ""]
    if from_test_browser(dir_):
        out += ["> **WARNING: some sessions were recorded in a headless test browser. That is test data, not people. Do not quote this report.**", ""]
    gave_up = {m: sum(1 for t in trials if t["participant"] in complete and t["mode"] == m and t.get("ended_by") == "gaveup") for m in MODES}
    out += [f"- tasks given up (a task given up counts as {LIMIT_S} s, the time limit, or longer if it took longer; rule fixed before the first session): " + ", ".join(f"{name(m)} {k}" for m, k in gave_up.items()), ""]
    insiders = [p for p in complete if p in set(team)]
    if unknown := sorted(set(team) - set(pp)):
        raise SystemExit(f"error: --team names {', '.join(unknown)}, but there is no such session")
    if insiders:
        out += [f"> **{len(insiders)} of {len(complete)} participants are members of the project team** ({', '.join(insiders)}). They know the app and its gestures and",
                "> want it to do well, so times and ratings probably look better here than they would with new users.", ""]
    if second == "eyes":
        px = defaultdict(set)
        for t in trials:
            if t["mode"] == "eyes" and t.get("gaze_error_px"):
                px[t["participant"]].add(int(t["gaze_error_px"]))
        out += ["- technique 1, hand: point at a word with the finger and hold; technique 2, eyes: look at the word. Everything else (thumbs up",
                "  and down, screens, tasks) is the same in both, and neither uses a keyboard or a mouse.",
                "- eye error in the accuracy test (median, px): " + (", ".join(f"{p} {'/'.join(map(str, sorted(v)))}" for p, v in sorted(px.items())) or "not measured"), ""]
    n = len(complete)
    out += ["## Design", "",
            "Within-subject: every participant used both techniques on two different task sets (3 tasks each). Each person's",
            "value per technique is the median of their trials (tasks done correctly: the share of the three tasks; survey measures: one value per technique). Factor **technique**",
            "has 2 levels, so the repeated-measures F equals the square of the paired t (checked by the script for every measure),",
            "and sphericity does not apply. The mixed ANOVA adds **order** (which technique came first) as a between-subjects factor.", ""]
    if n < 10:
        out += [f"> **Only {n} participants.** The power of these tests is very low: a non-significant result does NOT mean there is no",
                "> difference. Read the effect sizes (partial eta squared) and the individual values below, not only p.", ""]
    if n % 4:
        out += [f"> {n} is not a multiple of 4, so the Latin square in `src/study/design.ts` is not complete: the order of the techniques and",
                "> the pairing of task sets with techniques are not fully balanced. The order effect is tested below.", ""]

    rows_by_measure = []
    for label, key in TASK_MEASURES:
        agg = statistics.mean if key == "success" else statistics.median
        rows_by_measure.append((label, [(p, agg(pp[p]["camera"][key]), agg(pp[p][second][key])) for p in complete]))
    sc = defaultdict(dict)
    for r in scores:
        sc[r["participant"]][r["mode"]] = r
    for label, key in SURVEY_MEASURES:
        rows = []
        for p in complete:
            c, k = fnum(sc.get(p, {}).get("camera", {}).get(key)), fnum(sc.get(p, {}).get(second, {}).get(key))
            if c is not None and k is not None:
                rows.append((p, c, k))
        if rows:
            rows_by_measure.append((label, rows))

    out += ["## Effect of technique (one-way repeated-measures ANOVA)", "",
            f"| measure | n | {names[0]} mean | {names[1]} mean | F | p | partial η² | paired t |",
            "| --- | --- | --- | --- | --- | --- | --- | --- |"]
    tables = []
    for label, rows in rows_by_measure:
        analyse(label, rows, firsts, out, tables)
    out += ["", "n/a: every person had the same difference between the techniques (or no difference at all), so there is no",
            "error variance and F cannot be computed. Look at the individual values below."]
    out += ["", "Partial η² = SS technique / (SS technique + SS error). Rough guide (Cohen): .01 small, .06 medium, .14 large; with this few",
            "people the estimate itself is very uncertain.", ""]

    out += ["## Order effect (mixed ANOVA: technique within x order between)", "",
            "| measure | technique F | p | order F | p | technique x order F | p |", "| --- | --- | --- | --- | --- | --- | --- |"]
    for label, m, rows, groups in tables:
        if m is None:
            out.append(f"| {label} | n/a | | n/a | | n/a | |")
            continue
        w, b, i = m["within"], m["between"], m["interaction"]
        out.append(f"| {label} | F({w['df']}, {w['df_err']}) = {fmt(w['F'])} | {fmt_p(w['p'])} | F({b['df']}, {b['df_err']}) = {fmt(b['F'])} | {fmt_p(b['p'])} | F({i['df']}, {i['df_err']}) = {fmt(i['F'])} | {fmt_p(i['p'])} |")
    out += ["", "A large technique x order interaction means people did better on whichever technique came second (learning or tiredness),",
            "so the technique effect above has to be read with care.", ""]

    out += ["## Every participant's values", "", "The script removes and rounds nothing. Sessions that were repeated or went wrong are listed in the notes on the sessions.", ""]
    for label, rows in rows_by_measure:
        out += [f"**{label}**", "", f"| participant | first | {names[0]} | {names[1]} | difference |", "| --- | --- | --- | --- | --- |"]
        out += [f"| {p} | {name(firsts.get(p, '?'))} | {c:.2f} | {k:.2f} | {c - k:+.2f} |" for p, c, k in rows]
        out.append("")
    if fig_dir is not None:
        fig_dir.mkdir(parents=True, exist_ok=True)
        out += ["## Figures", "", "One line per participant (thin) and the mean (thick). Each dot is one person.", ""]
        for label, rows in rows_by_measure:
            if not rows:
                continue
            file = "".join(ch if ch.isalnum() else "_" for ch in label.split(" (")[0]).strip("_") + ".svg"
            svg_slopes(label, rows, fig_dir / file, names)
            out.append(f"![{label}]({fig_rel}/{file})")
        out.append("")
    out += ["## Limits", "",
            "- Small n: low power; p-values from 5 people are weak evidence in either direction.",
            "- The participants are not necessarily the people SignScribe is for (see docs/STUDY.md).",
            "- The task sets are matched by letter count only; set and order are not fully balanced with this n.",
            "- The camera technique measures what this build of the app could do at the time of the sessions.", ""]
    return "\n".join(out)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", required=True, type=Path, help="folder with the exports (flat, or one subfolder per session)")
    ap.add_argument("--out", type=Path, help="write the Markdown here (default: print)")
    ap.add_argument("--figures", type=Path, help="write SVG figures here (default: a 'results' folder next to --out)")
    ap.add_argument("--team", nargs="+", default=[], metavar="P01", help="participants who are members of the project team; the report says so")
    ap.add_argument("--notes", type=Path, help="Markdown written by hand (what happened in the sessions, docs/STUDY_SESSIONS.md); copied to the end of the report")
    a = ap.parse_args(argv)
    fig_dir = a.figures or (a.out.parent / "results" if a.out else None)
    rel = Path(fig_dir).name if fig_dir else "results"
    if a.out and fig_dir:
        try:
            rel = str(Path(fig_dir).resolve().relative_to(a.out.parent.resolve())).replace("\\", "/")
        except ValueError:
            rel = str(Path(fig_dir).resolve()).replace("\\", "/")
    report = build_report(a.dir, fig_dir, rel, a.team)
    if a.notes:
        report = report.rstrip() + "\n\n" + a.notes.read_text(encoding="utf-8").strip() + "\n"
    if a.out:
        a.out.parent.mkdir(parents=True, exist_ok=True)
        a.out.write_text(report, encoding="utf-8")
        print(f"wrote {a.out}")
    else:
        sys.stdout.write(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
