using UnityEngine;

namespace SignScribe.AR
{
    /// <summary>
    /// Real 3D text with Unity's built-in TextMesh: the same text drawn in several layers behind each other, the front one
    /// bright and the others darker, so the letters have a visible thickness when the object turns.
    /// No extra package is needed (TextMeshPro is not required).
    /// </summary>
    public static class Word3D
    {
        private static Font font;

        /// <summary>Unity's built-in font: LegacyRuntime.ttf from Unity 2022.2, Arial.ttf before.</summary>
        public static Font BuiltinFont()
        {
            if (font != null) return font;
            try { font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"); } catch { font = null; }
            if (font == null)
                try { font = Resources.GetBuiltinResource<Font>("Arial.ttf"); } catch { font = null; }
            return font;
        }

        /// <summary>
        /// A flat label (one layer). height = height of a capital letter in local units.
        /// </summary>
        public static TextMesh Label(Transform parent, string name, string text, float height, Color color,
            TextAnchor anchor = TextAnchor.MiddleCenter, int order = 0)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var tm = go.AddComponent<TextMesh>();
            var f = BuiltinFont();
            if (f != null)
            {
                tm.font = f;
                go.GetComponent<MeshRenderer>().sharedMaterial = f.material;
            }
            tm.text = text;
            tm.fontSize = 96;                 // drawn big, then scaled down: sharp letters
            tm.characterSize = height * 10f / tm.fontSize;
            tm.anchor = anchor;
            tm.alignment = anchor == TextAnchor.MiddleLeft || anchor == TextAnchor.UpperLeft
                ? TextAlignment.Left
                : TextAlignment.Center;
            tm.color = color;
            go.GetComponent<MeshRenderer>().sortingOrder = order;
            return tm;
        }

        /// <summary>
        /// The 3D word: `layers` copies stepped back by depth/layers. The front layer is drawn last (on top).
        /// </summary>
        public static GameObject Extruded(Transform parent, string text, float height, float depth,
            Color front, Color side, int layers = 10)
        {
            var root = new GameObject("Word3D");
            root.transform.SetParent(parent, false);
            for (int i = layers - 1; i >= 0; i--)
            {
                float t = layers == 1 ? 0f : i / (float)(layers - 1);
                var c = i == 0 ? front : Color.Lerp(side, side * 0.55f, t);
                c.a = 1f;
                var tm = Label(root.transform, i == 0 ? "Front" : $"Layer{i}", text, height, c,
                    TextAnchor.MiddleCenter, 100 - i);
                // +z is away from the camera in Unity, so deeper layers sit behind the front one
                tm.transform.localPosition = new Vector3(0f, 0f, depth * t);
            }
            return root;
        }
    }
}
