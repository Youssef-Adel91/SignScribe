using SignScribe.AR;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace SignScribe.AREditor
{
    /// <summary>
    /// Menu "SignScribe" in the Unity editor: builds the scenes from code, so no scene file has to be merged in git.
    /// </summary>
    public static class SignScribeMenu
    {
        private const string Folder = "Assets/Scenes";

        [MenuItem("SignScribe/1. Build webcam scene (no Vuforia)")]
        public static void BuildWebcamScene()
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            var cam = Camera.main;
            cam.transform.position = new Vector3(0f, 0f, -7f);
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.06f, 0.09f, 0.16f);
            cam.gameObject.AddComponent<WebcamBackground>();

            var root = new GameObject("SignScribe");
            var client = root.AddComponent<SignScribeClient>();
            var anchor = new GameObject("Word anchor");
            anchor.transform.position = new Vector3(-1.2f, 0.2f, 0f);
            var stage = anchor.AddComponent<WordStage>();
            stage.client = client;
            stage.size = 1f;
            stage.lift = 0f;
            var label = root.AddComponent<StatusLabel>();
            label.client = client;
            label.stage = stage;

            Save(scene, "SignScribeAR_Webcam");
        }

        [MenuItem("SignScribe/2. Add word stage under the selected Vuforia ImageTarget")]
        public static void AddToImageTarget()
        {
            var target = Selection.activeTransform;
            if (target == null)
            {
                EditorUtility.DisplayDialog("SignScribe",
                    "Select the ImageTarget in the Hierarchy first (GameObject > Vuforia Engine > Image Target, as in the lab).",
                    "OK");
                return;
            }
            var client = Object.FindObjectOfType<SignScribeClient>();
            if (client == null)
            {
                var root = new GameObject("SignScribe");
                client = root.AddComponent<SignScribeClient>();
                root.AddComponent<StatusLabel>();
                Undo.RegisterCreatedObjectUndo(root, "SignScribe client");
            }
            var anchor = new GameObject("SignScribe word stage");
            Undo.RegisterCreatedObjectUndo(anchor, "SignScribe word stage");
            anchor.transform.SetParent(target, false);
            var stage = anchor.AddComponent<WordStage>();
            stage.client = client;
            // the word's height = about one third of the marker width you typed in the Target Manager (0.15 m -> 0.05)
            stage.size = 0.05f;
            stage.lift = 0.6f;
            Selection.activeGameObject = anchor;
            EditorSceneManager.MarkSceneDirty(target.gameObject.scene);
        }

        [MenuItem("SignScribe/3. Show a test word (Play mode)")]
        public static void TestWord()
        {
            var client = Object.FindObjectOfType<SignScribeClient>();
            if (!Application.isPlaying || client == null)
            {
                EditorUtility.DisplayDialog("SignScribe", "Press Play first, in a scene with a SignScribeClient.", "OK");
                return;
            }
            // a TEST word, not from the app: it shows the layout without the server. The picture still needs internet.
            client.Inject(new WordMessage
            {
                type = "word",
                word = "DOCTOR",
                place = "Clinic",
                alphabet = "asl",
                source = "spell",
                note = "",
                info = new WordInfo
                {
                    title = "Physician (TEST word, not from the app)",
                    explanation = "A physician, or doctor, is a health professional who practises medicine.",
                    imageUrl = "",
                    pageUrl = "",
                    provider = "wikipedia",
                },
            });
        }

        private static void Save(UnityEngine.SceneManagement.Scene scene, string name)
        {
            if (!AssetDatabase.IsValidFolder(Folder)) AssetDatabase.CreateFolder("Assets", "Scenes");
            var path = $"{Folder}/{name}.unity";
            EditorSceneManager.SaveScene(scene, path);
            Debug.Log($"SignScribe: saved {path}. Press Play, then spell a word in the web app.");
        }
    }
}
