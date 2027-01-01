using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class Atlas {
    [STAThread]
    static int Main(string[] args) {
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.Title = "AtlasLedger · NVIDIA NVENC";
        int result = 1;
        try {
            string file;
            if (args.Length == 0) {
                using (var dialog = new OpenFileDialog()) {
                    dialog.Filter = "Atlas 足迹视频任务|*.atlas-job";
                    dialog.Title = "选择从 AtlasLedger 下载的任务";
                    dialog.RestoreDirectory = true;
                    if (dialog.ShowDialog() != DialogResult.OK) return 0;
                    file = dialog.FileName;
                }
            } else if (args.Length == 1) file = args[0];
            else throw new ArgumentException("每次请选择一个任务。");
            if (file.Contains("\"") || !file.EndsWith(".atlas-job", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("请选择 .atlas-job 文件。");
            file = Path.GetFullPath(file);
            var here = AppDomain.CurrentDomain.BaseDirectory;
            var info = new ProcessStartInfo {
                FileName = Path.Combine(here, @"runtime\node.exe"),
                Arguments = "--no-global-search-paths tools/atlas-win/main.mjs \"" + file + "\"",
                WorkingDirectory = here,
                UseShellExecute = false
            };
            foreach (string key in new string[]{"NODE_OPTIONS","NODE_PATH","NODE_COMPILE_CACHE","NODE_V8_COVERAGE"})
                info.EnvironmentVariables.Remove(key);
            Console.WriteLine("可以最小化此窗口或关闭网页。请保持电脑唤醒，取消请按 Ctrl+C。");
            Console.CancelKeyPress += (sender, e) => { e.Cancel = true; };
            using (var child = Process.Start(info)) {
                child.WaitForExit();
                result = child.ExitCode;
            }
        } catch (Exception error) {
            Console.Error.WriteLine(error.Message);
        }
        if (result != 0) Console.Error.WriteLine("任务未完成。请检查 NVIDIA 驱动、剩余磁盘空间及输出文件名。");
        if (!Console.IsInputRedirected && !Console.IsOutputRedirected) {
            Console.WriteLine("按任意键退出");
            Console.ReadKey(true);
        }
        return result;
    }
}
