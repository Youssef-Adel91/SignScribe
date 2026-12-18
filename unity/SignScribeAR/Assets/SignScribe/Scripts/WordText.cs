using System.Collections.Generic;
using System.Text;

namespace SignScribe.AR
{
    /// <summary>
    /// Text helpers with no Unity dependency, so they are tested outside Unity (unity/tests, run by
    /// tools/unity-check.sh with the Mono compiler).
    /// </summary>
    public static class WordText
    {
        /// <summary>Breaks text into lines of at most maxChars, at spaces; a longer single word is cut.</summary>
        public static string Wrap(string text, int maxChars)
        {
            if (string.IsNullOrEmpty(text) || maxChars < 1) return text ?? "";
            var lines = new List<string>();
            var line = new StringBuilder();
            foreach (var raw in text.Split(' '))
            {
                var w = raw;
                while (w.Length > maxChars)
                {
                    if (line.Length > 0) { lines.Add(line.ToString()); line.Clear(); }
                    lines.Add(w.Substring(0, maxChars));
                    w = w.Substring(maxChars);
                }
                if (w.Length == 0) continue;
                if (line.Length > 0 && line.Length + 1 + w.Length > maxChars)
                {
                    lines.Add(line.ToString());
                    line.Clear();
                }
                if (line.Length > 0) line.Append(' ');
                line.Append(w);
            }
            if (line.Length > 0) lines.Add(line.ToString());
            return string.Join("\n", lines);
        }

        public static bool IsArabic(char c) =>
            (c >= '؀' && c <= 'ۿ') || (c >= 'ݐ' && c <= 'ݿ') ||
            (c >= 'ࢠ' && c <= 'ࣿ') || (c >= 'ﭐ' && c <= '﷿') ||
            (c >= 'ﹰ' && c <= '﻿');

        public static bool HasArabic(string s)
        {
            if (string.IsNullOrEmpty(s)) return false;
            foreach (var c in s) if (IsArabic(c)) return true;
            return false;
        }

        /// <summary>
        /// Unity's built-in 3D text draws left to right and does not join Arabic letters. Reversing the characters at
        /// least puts an Arabic word in reading order (letters stay unjoined). Each line is reversed on its own.
        /// A shaping plugin (for example RTLTMPro with TextMeshPro) is needed for joined letters: unity/README.md.
        /// </summary>
        public static string ForDisplay(string s)
        {
            if (!HasArabic(s)) return s ?? "";
            var lines = s.Split('\n');
            for (int i = 0; i < lines.Length; i++)
            {
                var a = lines[i].ToCharArray();
                System.Array.Reverse(a);
                lines[i] = new string(a);
            }
            return string.Join("\n", lines);
        }

        /// <summary>The word as the 3D title shows it: capitals for English, as it is for Arabic.</summary>
        public static string Title(string word)
        {
            if (string.IsNullOrEmpty(word)) return "";
            var w = word.Trim();
            return HasArabic(w) ? ForDisplay(w) : w.ToUpperInvariant();
        }

        /// <summary>
        /// File name of the app's card icon for a word (Resources/CardIcons): lower case, spaces as '-'.
        /// "THANK YOU" -> "thank-you". Same rule as tools/unity-card-icons.mjs.
        /// </summary>
        public static string IconKey(string word)
        {
            if (string.IsNullOrEmpty(word)) return "";
            var parts = word.Trim().ToLowerInvariant().Split(new[] { ' ', '\t' }, System.StringSplitOptions.RemoveEmptyEntries);
            return string.Join("-", parts);
        }

        /// <summary>The line under the explanation that says where it comes from.</summary>
        public static string SourceLine(WordMessage m)
        {
            if (m == null || !m.HasInfo) return "";
            var who = m.info.provider == "dictionary" ? "dictionaryapi.dev" : "Wikipedia";
            var title = string.IsNullOrEmpty(m.info.title) ? "" : $" · \"{m.info.title}\"";
            return $"Source: {who}{title}";
        }

        /// <summary>
        /// Exponential back-off for reconnecting to the server: 1 s, 2 s, 4 s … at most maxSeconds.
        /// </summary>
        public static float RetryDelay(int failures, float firstSeconds = 1f, float maxSeconds = 15f)
        {
            if (failures < 1) return firstSeconds;
            var d = firstSeconds;
            for (int i = 1; i < failures && d < maxSeconds; i++) d *= 2f;
            return d > maxSeconds ? maxSeconds : d;
        }

        /// <summary>
        /// Splits a buffer of received text into complete lines; what is left (no newline yet) stays in rest.
        /// The server sends one JSON object per line.
        /// </summary>
        public static List<string> TakeLines(string buffer, out string rest)
        {
            var lines = new List<string>();
            int start = 0;
            for (int i = 0; i < buffer.Length; i++)
            {
                if (buffer[i] != '\n') continue;
                var line = buffer.Substring(start, i - start).Trim();
                if (line.Length > 0) lines.Add(line);
                start = i + 1;
            }
            rest = buffer.Substring(start);
            return lines;
        }
    }
}
