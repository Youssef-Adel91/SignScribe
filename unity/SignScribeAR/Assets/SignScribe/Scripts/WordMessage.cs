using System;

namespace SignScribe.AR
{
    /// <summary>
    /// One finished word as the SignScribe server pushes it to subscribers of the topic "word" (one JSON line each).
    /// Field names match src/nlp/protocol.ts (WordPush, WordInfo); JsonUtility fills them.
    /// JsonUtility cannot leave a nested object null: an absent "info" arrives as an empty WordInfo, see HasInfo.
    /// </summary>
    [Serializable]
    public class WordMessage
    {
        public string type;
        public string word;
        public string place;
        /// <summary>"asl" (English letters) or "arsl" (Arabic letters)</summary>
        public string alphabet;
        /// <summary>"spell" (spelt with signs) or "card" (a picture card)</summary>
        public string source;
        public WordInfo info;
        /// <summary>why there is no explanation, in plain words; empty when there is one</summary>
        public string note;

        public bool IsWord => type == "word" && !string.IsNullOrEmpty(word);
        public bool HasInfo => info != null && !string.IsNullOrEmpty(info.explanation);
        public bool HasImage => HasInfo && !string.IsNullOrEmpty(info.imageUrl);
    }

    [Serializable]
    public class WordInfo
    {
        public string title;
        public string explanation;
        public string imageUrl;
        public string pageUrl;
        /// <summary>"wikipedia" or "dictionary"</summary>
        public string provider;
    }

    /// <summary>Answers the server sends to our own requests (the subscribe acknowledgement).</summary>
    [Serializable]
    public class ServerReply
    {
        public string id;
        public bool ok;
        public string type;
        public string error;
        public string message;
    }
}
