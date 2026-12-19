// COMPILE CHECK ONLY. A tiny stand-in for the parts of the Unity API that unity/SignScribeAR uses, written from Unity's
// documentation, so tools/unity-check.sh can catch C# syntax and type mistakes without Unity. It is not Unity: a script
// that compiles against it can still fail in the real editor. Never copy this file into the Unity project.
#pragma warning disable CS0067, CS0649, CS0414
using System;
using System.Collections;

namespace UnityEngine
{
    public class Object
    {
        public string name;
        public static void Destroy(Object o) { }
        public static T FindObjectOfType<T>() where T : Object => null;
        public static implicit operator bool(Object o) => o != null;
    }
    public class Component : Object
    {
        public GameObject gameObject;
        public Transform transform;
        public T GetComponent<T>() => default;
    }
    public class Behaviour : Component { public bool enabled; }
    public class MonoBehaviour : Behaviour
    {
        public Coroutine StartCoroutine(IEnumerator e) => null;
        public void StopCoroutine(Coroutine c) { }
    }
    public sealed class Coroutine { }
    public class YieldInstruction { }
    public class AsyncOperation : YieldInstruction { }
    public sealed class GameObject : Object
    {
        public GameObject(string name) { }
        public Transform transform;
        public UnityEngine.SceneManagement.Scene scene;
        public T AddComponent<T>() where T : Component => default;
        public T GetComponent<T>() => default;
        public static GameObject CreatePrimitive(PrimitiveType t) => null;
    }
    public enum PrimitiveType { Sphere, Capsule, Cylinder, Cube, Plane, Quad }
    public class Transform : Component, IEnumerable
    {
        public Vector3 position, localPosition, localScale;
        public Quaternion localRotation;
        public void SetParent(Transform p, bool worldPositionStays) { }
        public IEnumerator GetEnumerator() => null;
    }
    public struct Vector2 { public float x, y; public Vector2(float x, float y) { this.x = x; this.y = y; } }
    public struct Vector3
    {
        public float x, y, z;
        public Vector3(float x, float y, float z) { this.x = x; this.y = y; this.z = z; }
        public static Vector3 one => new Vector3(1, 1, 1);
        public static Vector3 operator *(Vector3 a, float d) => a;
    }
    public struct Quaternion { public static Quaternion Euler(float x, float y, float z) => default; }
    public struct Color
    {
        public float r, g, b, a;
        public Color(float r, float g, float b, float a = 1f) { this.r = r; this.g = g; this.b = b; this.a = a; }
        public static Color white => new Color(1, 1, 1);
        public static Color Lerp(Color a, Color b, float t) => a;
        public static Color operator *(Color a, float d) => a;
    }
    public static class Mathf
    {
        public const float Deg2Rad = 0.0174532924f;
        public static float Sin(float f) => 0;
        public static float Tan(float f) => 0;
        public static float Clamp01(float v) => v;
        public static float Clamp(float v, float a, float b) => v;
        public static float Max(float a, float b) => a;
        public static int Max(int a, int b) => a;
    }
    public static class Time { public static float time; }
    public static class Debug
    {
        public static void Log(object o) { }
        public static void LogException(Exception e) { }
    }
    public static class Screen { public static int width, height; }
    public static class Application { public static bool isPlaying; }
    public static class Resources
    {
        public static T GetBuiltinResource<T>(string path) where T : Object => null;
        public static T Load<T>(string path) where T : Object => null;
    }
    public static class JsonUtility { public static T FromJson<T>(string json) => default; }
    public class Shader : Object { public static Shader Find(string n) => null; }
    public class Material : Object
    {
        public Material(Shader s) { }
        public Material(Material m) { }
        public Texture mainTexture;
        public Color color;
    }
    public class Texture : Object { public int width, height; }
    public class Texture2D : Texture
    {
        public Texture2D(int w, int h) { }
        public void SetPixel(int x, int y, Color c) { }
        public void Apply() { }
    }
    public class WebCamTexture : Texture
    {
        public WebCamTexture(string device, int w, int h, int fps) { }
        public static WebCamDevice[] devices;
        public bool isPlaying, videoVerticallyMirrored;
        public int videoRotationAngle;
        public void Play() { }
        public void Stop() { }
    }
    public struct WebCamDevice { public string name; }
    public class Font : Object
    {
        public Material material;
        public static Font CreateDynamicFontFromOSFont(string[] names, int size) => null;
    }
    public class Renderer : Component { public Material sharedMaterial; public int sortingOrder; }
    public class MeshRenderer : Renderer { }
    public class Collider : Component { }
    public enum TextAnchor { UpperLeft, UpperCenter, UpperRight, MiddleLeft, MiddleCenter, MiddleRight, LowerLeft, LowerCenter, LowerRight }
    public enum TextAlignment { Left, Center, Right }
    public sealed class TextMesh : Component
    {
        public string text;
        public Font font;
        public int fontSize;
        public float characterSize, lineSpacing;
        public TextAnchor anchor;
        public TextAlignment alignment;
        public Color color;
    }
    public enum CameraClearFlags { Skybox, SolidColor, Depth, Nothing }
    public class Camera : Behaviour
    {
        public static Camera main;
        public float fieldOfView, aspect;
        public CameraClearFlags clearFlags;
        public Color backgroundColor;
    }
    public struct Rect { public Rect(float x, float y, float w, float h) { } }
    public class GUISkin { public GUIStyle box; }
    public class GUIStyleState { public Color textColor; }
    public class GUIStyle
    {
        public GUIStyle(GUIStyle other) { }
        public int fontSize;
        public TextAnchor alignment;
        public bool wordWrap;
        public GUIStyleState normal;
    }
    public static class GUI
    {
        public static GUISkin skin;
        public static void Box(Rect r, string text, GUIStyle s) { }
    }
    [AttributeUsage(AttributeTargets.Field)] public class TooltipAttribute : Attribute { public TooltipAttribute(string t) { } }
    [AttributeUsage(AttributeTargets.Class)] public class RequireComponent : Attribute { public RequireComponent(Type t) { } }
}

namespace UnityEngine.SceneManagement { public struct Scene { } }

namespace UnityEngine.Networking
{
    public class UnityWebRequest : IDisposable
    {
        public enum Result { InProgress, Success, ConnectionError, ProtocolError, DataProcessingError }
        public Result result;
        public int timeout;
        public void SetRequestHeader(string k, string v) { }
        public UnityWebRequestAsyncOperation SendWebRequest() => null;
        public void Dispose() { }
    }
    public class UnityWebRequestAsyncOperation : AsyncOperation { }
    public static class UnityWebRequestTexture { public static UnityWebRequest GetTexture(string uri) => null; }
    public class DownloadHandlerTexture { public static Texture2D GetContent(UnityWebRequest r) => null; }
}

namespace UnityEditor
{
    [AttributeUsage(AttributeTargets.Method)] public class MenuItem : Attribute { public MenuItem(string p) { } }
    public static class EditorUtility { public static bool DisplayDialog(string t, string m, string ok) => true; }
    public static class Selection
    {
        public static UnityEngine.Transform activeTransform;
        public static UnityEngine.GameObject activeGameObject;
    }
    public static class Undo { public static void RegisterCreatedObjectUndo(UnityEngine.Object o, string n) { } }
    public static class AssetDatabase
    {
        public static bool IsValidFolder(string p) => true;
        public static string CreateFolder(string parent, string name) => "";
    }
}

namespace UnityEditor.SceneManagement
{
    public enum NewSceneSetup { EmptyScene, DefaultGameObjects }
    public enum NewSceneMode { Single, Additive }
    public static class EditorSceneManager
    {
        public static UnityEngine.SceneManagement.Scene NewScene(NewSceneSetup s, NewSceneMode m) => default;
        public static bool SaveScene(UnityEngine.SceneManagement.Scene s, string path) => true;
        public static bool MarkSceneDirty(UnityEngine.SceneManagement.Scene s) => true;
    }
}
