using UnityEngine;

namespace SignScribe.AR
{
    /// <summary>
    /// One line at the bottom of the screen: whether the server is connected, the webcam works, and the last word.
    /// Drawn with OnGUI, so no UI package or Canvas is needed.
    /// </summary>
    public class StatusLabel : MonoBehaviour
    {
        public SignScribeClient client;
        public WordStage stage;
        public WebcamBackground webcam;

        private GUIStyle style;

        private void Awake()
        {
            if (client == null) client = FindObjectOfType<SignScribeClient>();
            if (stage == null) stage = FindObjectOfType<WordStage>();
            if (webcam == null) webcam = FindObjectOfType<WebcamBackground>();
        }

        private void OnGUI()
        {
            if (style == null)
            {
                style = new GUIStyle(GUI.skin.box)
                {
                    fontSize = Mathf.Max(16, Screen.height / 40),
                    alignment = TextAnchor.MiddleLeft,
                    wordWrap = true,
                };
                style.normal.textColor = Color.white;
            }
            var line = client == null ? "No SignScribeClient in the scene" : client.Status;
            if (webcam != null && webcam.Problem.Length > 0) line += "  |  " + webcam.Problem;
            if (stage != null && stage.Current != null)
            {
                var m = stage.Current;
                line += $"  |  last word: {m.word} ({(m.source == "card" ? "picture card" : "spelt")}, {m.place})  |  picture: {stage.PictureSource}";
            }
            float h = style.fontSize * 2.2f;
            GUI.Box(new Rect(10, Screen.height - h - 10, Screen.width - 20, h), line, style);
        }
    }
}
