using System;
using System.Collections.Concurrent;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using UnityEngine;

namespace SignScribe.AR
{
    /// <summary>
    /// Connects to the SignScribe server's plain TCP socket (default 127.0.0.1:8788, the same socket the lab-style Python
    /// clients use), subscribes to the topic "word", and hands every finished word to the main thread.
    ///
    /// A reader thread does the blocking socket work (Lab 4: sockets and threads); Unity objects are only touched on the
    /// main thread, in Update. It reconnects by itself with a growing pause, so the server can be started after Unity.
    /// </summary>
    public class SignScribeClient : MonoBehaviour
    {
        [Tooltip("Computer that runs `npm run server`. 127.0.0.1 when Unity runs on the same laptop.")]
        public string host = "127.0.0.1";
        [Tooltip("The server's TCP port (TCP_PORT in .env, 8788 by default).")]
        public int port = 8788;

        /// <summary>Raised on the main thread for every finished word.</summary>
        public event Action<WordMessage> WordReceived;

        /// <summary>Plain status for the on-screen label.</summary>
        public string Status { get; private set; } = "starting";
        public bool Connected { get; private set; }

        private readonly ConcurrentQueue<WordMessage> words = new ConcurrentQueue<WordMessage>();
        private readonly ConcurrentQueue<string> statuses = new ConcurrentQueue<string>();
        private Thread reader;
        private volatile bool running;
        private TcpClient client;

        private void OnEnable()
        {
            running = true;
            reader = new Thread(ReadLoop) { IsBackground = true, Name = "SignScribe socket reader" };
            reader.Start();
        }

        private void OnDisable()
        {
            running = false;
            try { client?.Close(); } catch { /* already closed */ }
            if (reader != null && reader.IsAlive) reader.Join(500);
            reader = null;
        }

        private void Update()
        {
            while (statuses.TryDequeue(out var s)) Status = s;
            while (words.TryDequeue(out var w))
            {
                try { WordReceived?.Invoke(w); }
                catch (Exception e) { Debug.LogException(e); }
            }
        }

        private void Say(string s, bool connected)
        {
            Connected = connected;
            statuses.Enqueue(s);
        }

        private void ReadLoop()
        {
            int failures = 0;
            var buffer = new byte[4096];
            while (running)
            {
                try
                {
                    Say($"connecting to {host}:{port}…", false);
                    using (client = new TcpClient())
                    {
                        client.Connect(host, port);
                        var stream = client.GetStream();
                        var hello = Encoding.UTF8.GetBytes("{\"id\":\"unity-1\",\"type\":\"subscribe\",\"topic\":\"word\"}\n");
                        stream.Write(hello, 0, hello.Length);
                        failures = 0;
                        Say("connected, waiting for a finished word", true);
                        var text = "";
                        while (running)
                        {
                            int n = stream.Read(buffer, 0, buffer.Length);
                            if (n <= 0) break; // the server closed the connection
                            text += Encoding.UTF8.GetString(buffer, 0, n);
                            if (text.Length > 64 * 1024) text = ""; // never grow without end on a broken stream
                            foreach (var line in WordText.TakeLines(text, out text)) Handle(line);
                        }
                    }
                }
                catch (Exception e) when (e is SocketException || e is System.IO.IOException || e is ObjectDisposedException)
                {
                    // the server is not running yet, or went away: try again below
                }
                if (!running) break;
                failures++;
                var wait = WordText.RetryDelay(failures);
                Say($"no server at {host}:{port} (start it with `npm run server`); retrying in {wait:0} s", false);
                Thread.Sleep(TimeSpan.FromSeconds(wait));
            }
        }

        private void Handle(string line)
        {
            if (line.Contains("\"type\":\"word\"") && !line.Contains("\"ok\""))
            {
                WordMessage m = null;
                try { m = JsonUtility.FromJson<WordMessage>(line); } catch { /* not our message */ }
                if (m != null && m.IsWord) words.Enqueue(m);
                return;
            }
            ServerReply r = null;
            try { r = JsonUtility.FromJson<ServerReply>(line); } catch { /* ignore */ }
            if (r != null && !r.ok && !string.IsNullOrEmpty(r.message))
                Say($"server says: {r.message}", Connected);
        }

        /// <summary>For the editor menu and for testing without the web app: show a word as if it had arrived.</summary>
        public void Inject(WordMessage m)
        {
            if (m != null && m.IsWord) words.Enqueue(m);
        }
    }
}
