using System.Collections;
using UnityEngine;
using UnityEngine.Networking;

namespace SignScribe.AR
{
    /// <summary>
    /// Shows the last finished word as a 3D object, with its picture and a short explanation, on whatever this object is
    /// attached to:
    /// - Vuforia (as in the lab): make it a child of an ImageTarget, so the word stands on the printed marker and follows
    ///   it when the marker moves.
    /// - No Vuforia: the "webcam" scene from the menu SignScribe puts it in front of a live webcam picture.
    ///
    /// Layout in local units (1 = the height of the 3D word); `size` scales all of it to the anchor
    /// (Vuforia: about a third of the marker width typed in the Target Manager, 0.05 for 0.15; webcam scene: 1).
    /// </summary>
    public class WordStage : MonoBehaviour
    {
        public SignScribeClient client;
        [Tooltip("Height of the 3D word. Vuforia: about a third of the marker width typed in the Target Manager (0.05 for 0.15). Webcam scene: 1.")]
        public float size = 1f;
        [Tooltip("Lift above the anchor, in display units (keeps the word off the marker's surface).")]
        public float lift = 0.6f;
        [Tooltip("Show words from picture cards too, not only spelt words.")]
        public bool showCardWords = true;
        [Tooltip("Show the explanation panel under the word. Off = only the 3D word and its picture.")]
        public bool showExplanation = true;
        [Tooltip("When Wikipedia has no picture (or there is no internet), show the app's own card icon for the word, if it is a card word (Resources/CardIcons).")]
        public bool cardIconFallback = true;
        [Tooltip("Gentle turn left and right, in degrees, so the thickness of the letters can be seen.")]
        public float swayDegrees = 18f;
        public Color wordColor = new Color(0.37f, 0.92f, 0.83f);   // the app's teal (#5eead4)
        public Color sideColor = new Color(0.05f, 0.58f, 0.53f);   // darker teal for the letter sides
        public Color textColor = Color.white;
        public Color panelColor = new Color(0.06f, 0.09f, 0.16f, 0.88f); // the app's dark camera pill

        /// <summary>The word on show, for the status label and for tests in the editor.</summary>
        public WordMessage Current { get; private set; }
        /// <summary>Where the picture on show came from: "Wikipedia", "card icon", "loading" or "none".</summary>
        public string PictureSource { get; private set; } = "none";

        private Transform display;
        private float shownAt;
        private Coroutine loading;
        private static Material unlitTexture, unlitColor, unlitTransparent;

        private void Awake()
        {
            if (client == null) client = FindObjectOfType<SignScribeClient>();
        }

        private void OnEnable()
        {
            if (client != null) client.WordReceived += Show;
        }

        private void OnDisable()
        {
            if (client != null) client.WordReceived -= Show;
        }

        private void Update()
        {
            if (display == null) return;
            float t = Time.time - shownAt;
            // pop in over 0.35 s (ease out), then sway gently and float a little
            float k = Mathf.Clamp01(t / 0.35f);
            float pop = 1f - (1f - k) * (1f - k) * (1f - k);
            display.localScale = Vector3.one * (size * pop);
            display.localRotation = Quaternion.Euler(0f, Mathf.Sin(t * 0.9f) * swayDegrees, 0f);
            display.localPosition = new Vector3(0f, size * (lift + 0.04f * Mathf.Sin(t * 1.7f)), 0f);
        }

        /// <summary>Replaces what is shown by this word.</summary>
        public void Show(WordMessage m)
        {
            if (m == null || !m.IsWord) return;
            if (m.source == "card" && !showCardWords) return;
            Current = m;
            if (loading != null) StopCoroutine(loading);
            if (display != null) Destroy(display.gameObject);

            display = new GameObject("SignScribe word").transform;
            display.SetParent(transform, false);
            shownAt = Time.time;

            // 1. the word in 3D
            Word3D.Extruded(display, WordText.Title(m.word), 1f, 0.22f, wordColor, sideColor);

            // 2. the explanation on a dark panel below it, with its source (can be switched off)
            if (showExplanation) ShowExplanation(m);

            // 3. the picture to the right of the word: Wikipedia's, else the app's card icon, else none
            PictureSource = "none";
            if (m.HasImage)
            {
                PictureSource = "loading";
                loading = StartCoroutine(LoadPicture(m.info.imageUrl, m.word));
            }
            else ShowCardIcon(m.word);
        }

        private void ShowExplanation(WordMessage m)
        {
            var panel = MakeQuad(display, "Panel", PanelMaterial(panelColor), new Vector3(0f, -1.55f, 0.05f), new Vector2(4.4f, 1.9f));
            panel.GetComponent<Renderer>().sortingOrder = 0;
            var info = m.HasInfo
                ? WordText.ForDisplay(WordText.Wrap(m.info.explanation, 46))
                : (string.IsNullOrEmpty(m.note) ? "No explanation for this word." : m.note);
            var text = Word3D.Label(display, "Explanation", info, 0.16f, textColor, TextAnchor.UpperLeft, 20);
            text.transform.localPosition = new Vector3(-2.05f, -0.75f, 0f);
            text.lineSpacing = 1.05f;
            var src = Word3D.Label(display, "Source", WordText.SourceLine(m), 0.12f, new Color(0.7f, 0.75f, 0.8f),
                TextAnchor.LowerLeft, 20);
            src.transform.localPosition = new Vector3(-2.05f, -2.4f, 0f);
        }

        /// <summary>The app's own picture-card icon for this word, when there is one and the fallback is on.</summary>
        private void ShowCardIcon(string word)
        {
            PictureSource = "none";
            if (!cardIconFallback || display == null) return;
            var tex = Resources.Load<Texture2D>("CardIcons/" + WordText.IconKey(word));
            if (tex == null) return;
            ShowPicture(tex, true);
            PictureSource = "card icon";
        }

        private void ShowPicture(Texture2D tex, bool transparent)
        {
            float h = 1.8f;
            float w = Mathf.Clamp(h * tex.width / (float)tex.height, 0.6f, 3f);
            var mat = new Material(transparent ? UnlitTransparent() : UnlitTexture()) { mainTexture = tex };
            MakeQuad(display, "Picture", mat, new Vector3(2.2f + w / 2f, 0.2f, 0.02f), new Vector2(w, h));
        }

        private IEnumerator LoadPicture(string url, string word)
        {
            using (var req = UnityWebRequestTexture.GetTexture(url))
            {
                req.timeout = 8;
                // Wikimedia asks every program to say who it is
                req.SetRequestHeader("User-Agent", "SignScribeAR/1.0 (HCI course project)");
                yield return req.SendWebRequest();
                if (display == null) yield break;
                Texture2D tex = null;
                if (req.result == UnityWebRequest.Result.Success) tex = DownloadHandlerTexture.GetContent(req);
                if (tex == null || tex.width == 0)
                {
                    // no internet on this computer, or the download failed: the card icon if there is one
                    ShowCardIcon(word);
                    yield break;
                }
                ShowPicture(tex, false);
                PictureSource = "Wikipedia";
            }
        }

        private static Material UnlitTransparent()
        {
            if (unlitTransparent == null) unlitTransparent = new Material(Shader.Find("Unlit/Transparent"));
            return unlitTransparent;
        }

        private static Material UnlitTexture()
        {
            if (unlitTexture == null) unlitTexture = new Material(Shader.Find("Unlit/Texture"));
            return unlitTexture;
        }

        private static Material PanelMaterial(Color c)
        {
            if (unlitColor == null)
            {
                // a transparent colour that is not lit, so the panel reads the same in any light
                var shader = Shader.Find("Unlit/Transparent") ?? Shader.Find("Sprites/Default");
                unlitColor = new Material(shader);
            }
            var m = new Material(unlitColor);
            var tex = new Texture2D(1, 1);
            tex.SetPixel(0, 0, c);
            tex.Apply();
            m.mainTexture = tex;
            m.color = Color.white;
            return m;
        }

        private static GameObject MakeQuad(Transform parent, string name, Material mat, Vector3 pos, Vector2 scale)
        {
            var q = GameObject.CreatePrimitive(PrimitiveType.Quad);
            q.name = name;
            var col = q.GetComponent<Collider>();
            if (col != null) Destroy(col);
            q.transform.SetParent(parent, false);
            q.transform.localPosition = pos;
            q.transform.localScale = new Vector3(scale.x, scale.y, 1f);
            q.GetComponent<Renderer>().sharedMaterial = mat;
            return q;
        }
    }
}
