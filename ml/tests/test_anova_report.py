"""ANOVA checked against published worked examples (expected numbers typed from the sources, not from our code),
against scipy / statsmodels when installed, and the report checked on made-up exports."""
import csv
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent / "analysis"))
import anova_report as ar  # noqa: E402

# Bissonnette, "One-Factor ANOVA (RM Design) Solution", Stats Homework documentation, Berry College
# (sites.berry.edu/vbissonnette). 8 subjects x 3 conditions. Published table:
# Treatment SS 154.08 df 2 MS 77.042 F 5.80; Subjects SS 263.82 df 7; Error SS 185.92 df 14 MS 13.280; Total SS 603.83 df 23
BISSONNETTE = [[15, 17, 19], [2, 7, 4], [11, 12, 6], [13, 15, 5], [12, 12, 7], [2, 18, 11], [8, 12, 5], [9, 14, 2]]

# Wendorf, Sourcebook, "Repeated Measures ANOVA" worked example (cwendorf.github.io/Sourcebook). 4 cases x 2 levels.
# Published: Subjects SS 27.000 df 3; Effect SS 32.000 df 1 MS 32.000 F 10.667 p 0.047 partial eta2 0.780; Error SS 9.000 df 3 MS 3.000
WENDORF = [[0, 4], [0, 7], [3, 4], [5, 9]]


def test_textbook_three_levels_bissonnette():
    a = ar.rm_anova(BISSONNETTE)
    assert a["ss_cond"] == pytest.approx(154.08, abs=0.005)
    assert a["ss_subj"] == pytest.approx(263.82, abs=0.015)  # the page rounds 263.83 down (its SS column sums to 603.82)
    assert a["ss_err"] == pytest.approx(185.92, abs=0.005)
    assert a["ss_total"] == pytest.approx(603.83, abs=0.005)
    assert (a["df_cond"], a["df_subj"], a["df_err"]) == (2, 7, 14)
    assert a["ms_cond"] == pytest.approx(77.042, abs=0.0005)
    assert a["ms_err"] == pytest.approx(13.280, abs=0.0005)
    assert round(a["F"], 2) == 5.80
    assert a["p"] < 0.05  # the page: F(2,14) = 5.80 > critical 3.74 at alpha .05


def test_textbook_two_levels_wendorf_with_p_and_eta():
    a = ar.rm_anova(WENDORF)
    assert a["ss_subj"] == pytest.approx(27.0, abs=5e-4)
    assert a["ss_cond"] == pytest.approx(32.0, abs=5e-4)
    assert a["ss_err"] == pytest.approx(9.0, abs=5e-4)
    assert (a["df_cond"], a["df_err"]) == (1, 3)
    assert a["F"] == pytest.approx(10.667, abs=5e-4)
    assert round(a["p"], 3) == 0.047
    assert round(a["eta_p2"], 3) == 0.780


def test_two_levels_f_equals_paired_t_squared():
    x = [c for c, _ in WENDORF]
    y = [k for _, k in WENDORF]
    assert ar.rm_anova(WENDORF)["F"] == pytest.approx(ar.paired_t(x, y) ** 2)


def test_f_distribution_against_known_critical_values():
    # tabled critical values: F(2,14) at .05 = 3.74, F(1,3) at .05 = 10.128 (both quoted by the sources above)
    assert ar.f_sf(3.7389, 2, 14) == pytest.approx(0.05, abs=2e-4)
    assert ar.f_sf(10.128, 1, 3) == pytest.approx(0.05, abs=2e-4)
    assert ar.f_sf(0, 1, 3) == 1.0


def test_f_distribution_matches_scipy():
    stats = pytest.importorskip("scipy.stats")
    for f, d1, d2 in [(0.3, 1, 4), (5.8, 2, 14), (12.0, 1, 3), (2.2, 3, 20), (50.0, 1, 8)]:
        assert ar.f_sf(f, d1, d2) == pytest.approx(stats.f.sf(f, d1, d2), rel=1e-9, abs=1e-12)


def test_matches_statsmodels_anovarm_when_installed():
    sm = pytest.importorskip("statsmodels.stats.anova")
    pd = pytest.importorskip("pandas")
    rows = [{"s": i, "c": j, "y": v} for i, r in enumerate(BISSONNETTE) for j, v in enumerate(r)]
    res = sm.AnovaRM(pd.DataFrame(rows), "y", "s", within=["c"]).fit().anova_table
    ours = ar.rm_anova(BISSONNETTE)
    assert ours["F"] == pytest.approx(res["F Value"].iloc[0], rel=1e-9)
    assert ours["p"] == pytest.approx(res["Pr > F"].iloc[0], rel=1e-7)


def test_mixed_anova_two_by_two_equals_the_t_tests():
    """with 2 within levels and 2 groups: interaction F = t^2 of an independent t-test on the differences,
    order (between) F = t^2 of an independent t-test on the subject means"""
    stats = pytest.importorskip("scipy.stats")
    data = [[40, 22], [35, 25], [50, 30], [42, 20], [38, 28], [45, 21], [33, 26]]
    groups = ["camera", "keyboard", "camera", "keyboard", "camera", "keyboard", "camera"]
    m = ar.mixed_anova(data, groups)
    g1 = [i for i, g in enumerate(groups) if g == "camera"]
    g2 = [i for i, g in enumerate(groups) if g == "keyboard"]
    diff = [r[0] - r[1] for r in data]
    mean = [sum(r) / 2 for r in data]
    t_int = stats.ttest_ind([diff[i] for i in g1], [diff[i] for i in g2]).statistic
    t_bet = stats.ttest_ind([mean[i] for i in g1], [mean[i] for i in g2]).statistic
    assert m["interaction"]["F"] == pytest.approx(t_int**2, rel=1e-9)
    assert m["between"]["F"] == pytest.approx(t_bet**2, rel=1e-9)
    assert (m["within"]["df"], m["within"]["df_err"], m["between"]["df_err"]) == (1, 5, 5)


# ------------------------------------------------------------- report on made-up exports
TRIAL_HEAD = ["participant", "block", "mode", "task_set", "task", "started_at", "duration_ms", "errors", "corrections", "rejections", "backs", "hand_lost", "attempts", "success", "ended_by", "camera_fps", "model_ms_mean", "delegate", "final_text"]
SCORE_HEAD = ["participant", "block", "mode", "satisfaction", "engagement", "usability", "sus"]


def write(path, header, rows):
    with path.open("w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(header)
        w.writerows(rows)


def session_folder(d: Path, idx: int, camera_first: bool):
    """one laptop's export; every laptop calls its participant '0' on purpose"""
    d.mkdir(parents=True)
    order = ["camera", "keyboard"] if camera_first else ["keyboard", "camera"]
    trials, scores = [], []
    for block, mode in enumerate(order):
        for k in range(3):
            secs = (40 + idx * idx % 7 if mode == "camera" else 22 + idx % 3) + k
            trials.append([0, block, mode, "A", f"T{k}", f"2026-12-0{idx}T00:0{k}:{block}0Z", int(secs * 1000), idx % 2 + (1 if mode == "camera" else 0), 0, 0, 0, 0, 1, "true", "done", "", "", "", "x"])
        scores.append([0, block, mode, 3.0 + idx * 0.2, 3.5, 3.2 + (idx % 2) * 0.4 if mode == "camera" else 4.1, 60 + idx * idx % 9 if mode == "camera" else 78 + idx])
    write(d / "signscribe-trials-2026-12-0.csv", TRIAL_HEAD, trials)
    write(d / "signscribe-scores-2026-12-0.csv", SCORE_HEAD, scores)


def test_report_from_five_session_folders(tmp_path):
    for i in range(1, 6):
        session_folder(tmp_path / f"P0{i}", i, camera_first=i <= 3)
    figs = tmp_path / "figs"
    r = ar.build_report(tmp_path, figs, "figs")
    assert "participants with both techniques: **5**" in r
    assert "camera first: 3, keyboard first: 2" in r
    for p in ["P01", "P02", "P03", "P04", "P05"]:
        assert f"| {p} |" in r
    assert "| time per task (s) | 5 |" in r and "F(1, 4) = n/a" not in r.split("| errors")[0] and "SUS (0-100)" in r and "F(1, 4)" in r
    assert "Order effect" in r and "F(1, 3)" in r  # mixed: between df_err = n - groups = 3
    assert "not a multiple of 4" in r and "very low" in r
    assert len(list(figs.glob("*.svg"))) >= 5


def test_missing_technique_is_left_out_and_said(tmp_path):
    for i in range(1, 4):
        session_folder(tmp_path / f"P0{i}", i, True)
    f = tmp_path / "P03" / "signscribe-trials-2026-12-0.csv"
    rows = list(csv.reader(f.open()))
    write(f, rows[0], [r for r in rows[1:] if r[2] == "camera"])
    r = ar.build_report(tmp_path)
    assert "both techniques: **2**" in r and "left out (a technique is missing): P03" in r


def test_second_export_of_one_laptop_does_not_mix_people(tmp_path):
    """the browser keeps all sessions: the P02 export also holds participant 1. Only participant 2 may count as P02."""
    def trial(p, block, mode, secs):
        return [p, block, mode, "A", "A1", f"2026-12-22T0{p}:0{block}:00Z", secs * 1000, 0, 0, 0, 0, 0, 1, "true", "done", "", "", "", "x"]
    one = [trial(1, 0, "keyboard", 10), trial(1, 1, "camera", 20)]
    two = [trial(2, 0, "camera", 90), trial(2, 1, "keyboard", 50)]
    for name, rows in (("P01", one), ("P02", one + two)):
        (tmp_path / name).mkdir()
        write(tmp_path / name / "signscribe-trials-2026-12-22.csv", TRIAL_HEAD, rows)
    r = ar.build_report(tmp_path)
    assert "| P01 | keyboard | 20.00 | 10.00 |" in r and "| P02 | camera | 90.00 | 50.00 |" in r
    (tmp_path / "P02").rename(tmp_path / "P07")
    with pytest.raises(SystemExit, match="P07"):
        ar.build_report(tmp_path)


def test_warns_about_test_browser_data_and_counts_given_up_tasks(tmp_path):
    session_folder(tmp_path / "P01", 1, True)
    assert "WARNING" not in ar.build_report(tmp_path) and "camera 0, keyboard 0" in ar.build_report(tmp_path)
    write(tmp_path / "P01" / "signscribe-session-2026-12-22.csv", ["participant", "user_agent"], [[0, "HeadlessChrome/140"]])
    assert "test data, not people" in ar.build_report(tmp_path)


def test_team_members_among_the_participants_are_named(tmp_path):
    for i in range(1, 6):
        session_folder(tmp_path / f"P0{i}", i, i % 2 == 0)
    r = ar.build_report(tmp_path, team=["P01", "P02", "P03", "P04"])
    assert "4 of 5 participants are members of the project team** (P01, P02, P03, P04)" in r
    assert "project team" not in ar.build_report(tmp_path)
    with pytest.raises(SystemExit, match="P09"):
        ar.build_report(tmp_path, team=["P09"])


def test_eye_pointer_as_the_second_technique(tmp_path):
    for i in range(1, 6):
        session_folder(tmp_path / f"P0{i}", i, i % 2 == 0)
        for f in (tmp_path / f"P0{i}").glob("*.csv"):
            f.write_text(f.read_text().replace("keyboard", "eyes"))
    r = ar.build_report(tmp_path)
    assert "hand pointing vs eye pointing" in r and "| hand mean | eyes mean |" in r and "hand first: 2, eyes first: 3" in r
    f = next((tmp_path / "P03").glob("signscribe-trials*.csv"))
    f.write_text(f.read_text().replace("eyes", "keyboard"))
    with pytest.raises(SystemExit, match="different studies"):
        ar.build_report(tmp_path)


def test_a_task_given_up_is_not_a_fast_task(tmp_path):
    session_folder(tmp_path / "P01", 1, True)
    f = tmp_path / "P01" / "signscribe-trials-2026-12-0.csv"
    rows = list(csv.reader(f.open()))
    for r in rows[1:]:
        if r[2] == "keyboard":
            r[6], r[13], r[14] = "18000", "false", "gaveup"  # gave up after 18 s
    write(f, rows[0], rows[1:])
    r = ar.build_report(tmp_path)
    assert "| 180.00 |" in r and "camera 0, keyboard 3" in r
    assert "| P01 | camera | 1.00 | 0.00 | +1.00 |" in r  # tasks done correctly


def test_empty_folder(tmp_path):
    assert "No trials found" in ar.build_report(tmp_path)


def test_cli_writes_markdown_and_figures(tmp_path):
    for i in range(1, 6):
        session_folder(tmp_path / "ex" / f"P0{i}", i, i % 2 == 0)
    out = tmp_path / "docs" / "RESULTS.md"
    assert ar.main(["--dir", str(tmp_path / "ex"), "--out", str(out)]) == 0
    text = out.read_text()
    assert "](results/" in text and (tmp_path / "docs" / "results").is_dir()
    assert not math.isnan(len(text))


def test_session_notes_are_copied_into_the_report(tmp_path):
    notes = tmp_path / "notes.md"
    notes.write_text("## Notes on the sessions\n\nP05 started four times.\n", encoding="utf-8")
    exports = tmp_path / "exports"
    exports.mkdir()
    headline = "# Results"
    ar_report = ar.build_report
    try:
        ar.build_report = lambda *a, **k: headline + "\n"
        ar.main(["--dir", str(exports), "--out", str(tmp_path / "R.md"), "--notes", str(notes)])
    finally:
        ar.build_report = ar_report
    text = (tmp_path / "R.md").read_text(encoding="utf-8")
    assert text.startswith(headline) and text.endswith("P05 started four times.\n")
