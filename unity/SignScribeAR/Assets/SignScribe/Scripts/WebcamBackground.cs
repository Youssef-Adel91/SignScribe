using UnityEngine;

namespace SignScribe.AR
{
    /// <summary>
    /// The live camera picture behind the 3D word, for the scene WITHOUT Vuforia (with Vuforia its AR Camera draws the
    /// picture). Fills the view of the camera it is attached to.
    ///
    /// One webcam, one program: on Windows the browser app already holds the laptop webcam. Give Unity a second camera
    /// (a USB webcam, or a phone used as a webcam) and put part of its name in `deviceNameContains`. unity/README.md
    /// </summary>
    [RequireComponent(typeof(Camera))]
    public class WebcamBackground : MonoBehaviour
    {
        [Tooltip("Part of the webcam's name (see the Console at start). Empty = the last camera in the list, which is usually the one plugged in last.")]
        public string deviceNameContains = "";
        [Tooltip("Show the picture like a mirror (as the SignScribe web app does).")]
        public bool mirror = true;
        public float distance = 20f;

        public string Problem { get; private set; } = "";

        private WebCamTexture cam;
        private Transform quad;
        private Camera view;

        private void Start()
        {
            view = GetComponent<Camera>();
            var devices = WebCamTexture.devices;
            if (devices.Length == 0)
            {
                Problem = "No webcam found";
                return;
            }
            string chosen = devices[devices.Length - 1].name;
            for (int i = 0; i < devices.Length; i++)
            {
                Debug.Log($"SignScribe: webcam {i}: {devices[i].name}");
                if (deviceNameContains.Length > 0 &&
                    devices[i].name.ToLowerInvariant().Contains(deviceNameContains.ToLowerInvariant()))
                    chosen = devices[i].name;
            }
            cam = new WebCamTexture(chosen, 1280, 720, 30);
            cam.Play();

            var q = GameObject.CreatePrimitive(PrimitiveType.Quad);
            q.name = "Webcam picture";
            var col = q.GetComponent<Collider>();
            if (col != null) Destroy(col);
            q.transform.SetParent(transform, false);
            q.transform.localPosition = new Vector3(0f, 0f, distance);
            var mat = new Material(Shader.Find("Unlit/Texture")) { mainTexture = cam };
            q.GetComponent<Renderer>().sharedMaterial = mat;
            q.GetComponent<Renderer>().sortingOrder = -100;
            quad = q.transform;
        }

        private void Update()
        {
            if (cam == null || quad == null) return;
            if (!cam.isPlaying || cam.width < 32)
            {
                Problem = "The webcam gives no picture (is another program using it?)";
                return;
            }
            Problem = "";
            // cover the whole view at `distance`, keeping the picture's shape
            float viewH = 2f * distance * Mathf.Tan(view.fieldOfView * 0.5f * Mathf.Deg2Rad);
            float viewW = viewH * view.aspect;
            float aspect = cam.width / (float)cam.height;
            float h = Mathf.Max(viewH, viewW / aspect);
            float w = h * aspect;
            quad.localScale = new Vector3(mirror ? -w : w, cam.videoVerticallyMirrored ? -h : h, 1f);
            quad.localRotation = Quaternion.Euler(0f, 0f, -cam.videoRotationAngle);
        }

        private void OnDestroy()
        {
            if (cam != null) cam.Stop();
        }
    }
}
