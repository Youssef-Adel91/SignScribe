// Tests for the Unity-free helpers (WordText, WordMessage). Run: bash tools/unity-check.sh
using System;
using SignScribe.AR;

public static class WordTextTests
{
    static int failed;
    static void Check(string name, bool ok, string detail = "")
    {
        Console.WriteLine($"{(ok ? "PASS" : "FAIL")}  {name}{(detail.Length > 0 ? "  -> " + detail : "")}");
        if (!ok) failed++;
    }

    public static int Main()
    {
        // wrapping the explanation
        var w = WordText.Wrap("A physician is a health professional who practises medicine.", 20);
        Check("wrap: no line longer than the limit", Array.TrueForAll(w.Split('\n'), l => l.Length <= 20), w.Replace("\n", " | "));
        Check("wrap: keeps every word", w.Replace("\n", " ") == "A physician is a health professional who practises medicine.");
        Check("wrap: a word longer than a line is cut", WordText.Wrap("abcdefghij", 4) == "abcd\nefgh\nij");
        Check("wrap: empty stays empty", WordText.Wrap("", 10) == "" && WordText.Wrap(null, 10) == "");

        // title and Arabic
        Check("title: English in capitals", WordText.Title(" doctor ") == "DOCTOR");
        Check("arabic: detected", WordText.HasArabic("طبيب") && !WordText.HasArabic("doctor"));
        Check("arabic: reversed for left-to-right 3D text", WordText.Title("طبيب") == "بيبط");
        Check("arabic: each line reversed on its own", WordText.ForDisplay("اب\nجد") == "با\nدج");
        Check("english text is not reversed", WordText.ForDisplay("abc") == "abc");

        // the line that names the source
        var m = new WordMessage { type = "word", word = "DOCTOR", info = new WordInfo { title = "Physician", explanation = "x y z", provider = "wikipedia" } };
        Check("source line names Wikipedia and the article", WordText.SourceLine(m) == "Source: Wikipedia · \"Physician\"", WordText.SourceLine(m));
        m.info.provider = "dictionary";
        Check("source line names the dictionary", WordText.SourceLine(m).StartsWith("Source: dictionaryapi.dev"));
        var none = new WordMessage { type = "word", word = "X", info = new WordInfo() };
        Check("an empty info (JsonUtility's null) has no explanation and no picture", !none.HasInfo && !none.HasImage && WordText.SourceLine(none) == "");
        Check("a message that is not a word is ignored", !new WordMessage { type = "subscribe", word = "x" }.IsWord && !new WordMessage { type = "word", word = "" }.IsWord);

        // card icon file names (same rule as tools/unity-card-icons.mjs)
        Check("icon key: lower case, spaces as dashes", WordText.IconKey(" THANK  YOU ") == "thank-you" && WordText.IconKey("Water") == "water");
        Check("icon key: empty stays empty", WordText.IconKey("") == "" && WordText.IconKey(null) == "");
        foreach (var icon in new[] { "doctor", "pain", "medicine", "water", "help", "thank-you", "price", "size", "pay", "bag", "meeting", "email", "break", "question", "food", "family" })
            Check($"icon file exists for {icon}", System.IO.File.Exists($"unity/SignScribeAR/Assets/SignScribe/Resources/CardIcons/{icon}.png"));

        // reconnecting
        Check("retry: 1, 2, 4, 8, then at most 15 s",
            WordText.RetryDelay(1) == 1f && WordText.RetryDelay(2) == 2f && WordText.RetryDelay(4) == 8f && WordText.RetryDelay(9) == 15f);

        // one JSON object per line from the socket
        var lines = WordText.TakeLines("{\"a\":1}\n{\"b\":2}\n{\"c\"", out var rest);
        Check("lines: complete lines out, the half line kept", lines.Count == 2 && lines[1] == "{\"b\":2}" && rest == "{\"c\"");
        lines = WordText.TakeLines(rest + ":3}\r\n", out rest);
        Check("lines: the half line completes with the next chunk (CRLF too)", lines.Count == 1 && lines[0] == "{\"c\":3}" && rest == "");

        Console.WriteLine(failed == 0 ? "all passed" : $"{failed} failed");
        return failed == 0 ? 0 : 1;
    }
}
