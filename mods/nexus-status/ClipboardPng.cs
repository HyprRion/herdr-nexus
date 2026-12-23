// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
// Compile with .NET Framework csc /target:exe /optimize+ /r:System.Drawing.dll /r:System.Windows.Forms.dll
// Herdr launches this only for a local Claude image paste. Never change clipboard contents.
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

static class ClipboardPng {
    [DllImport("user32.dll")]
    static extern uint GetClipboardSequenceNumber();

    static void Expire(string folder) {
        try {
            var cutoff = DateTime.UtcNow.AddHours(-24);
            foreach (var f in Directory.EnumerateFiles(folder, "paste-*.png")) {
                Guid id;
                string name = Path.GetFileNameWithoutExtension(f);
                if (name.Length == 38 && Guid.TryParseExact(name.Substring(6), "N", out id)) {
                    try {
                        if (File.GetLastWriteTimeUtc(f) < cutoff && (File.GetAttributes(f) & FileAttributes.ReparsePoint) == 0)
                            File.Delete(f);
                    } catch (IOException) {} catch (UnauthorizedAccessException) {}
                }
            }
        } catch (IOException) {} catch (UnauthorizedAccessException) {}
    }

    static string Save(IDataObject data) {
        if (data == null) return "none";
        if (data.GetDataPresent(DataFormats.FileDrop)) return "files";
        if (data.GetDataPresent(DataFormats.UnicodeText)) return "text";
        using (Stream png = data.GetDataPresent("PNG", false) ? data.GetData("PNG", false) as Stream : null) {
            if (png != null && png.CanSeek) png.Position = 0;
            using (Image image = png != null ? Image.FromStream(png, false, true) : data.GetData(DataFormats.Bitmap, true) as Image) {
                if (image == null) return "none";
                if ((long)image.Width * image.Height > 67108864) throw new InvalidDataException();
                string dir = Path.Combine(Path.GetTempPath(), "Herdr-Claude-Paste");
                Directory.CreateDirectory(dir);
                if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0) throw new IOException();
                string path = Path.Combine(dir, "paste-" + Guid.NewGuid().ToString("N") + ".png");
                using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                    if (png != null && png.CanSeek && image.RawFormat.Guid == ImageFormat.Png.Guid) {
                        png.Position = 0;
                        png.CopyTo(output);
                    } else image.Save(output, ImageFormat.Png);
                }
                Expire(dir);
                return path;
            }
        }
    }

    [STAThread]
    static int Main() {
        try {
            uint seq = GetClipboardSequenceNumber();
            string result = Save(Clipboard.GetDataObject());
            if (seq != 0 && GetClipboardSequenceNumber() != seq) return 2;
            byte[] bytes = System.Text.Encoding.UTF8.GetBytes(result);
            using (Stream output = Console.OpenStandardOutput()) output.Write(bytes, 0, bytes.Length);
            return 0;
        } catch (Exception e) {
            Console.Error.WriteLine(e.GetType().Name);
            return 1;
        }
    }
}
