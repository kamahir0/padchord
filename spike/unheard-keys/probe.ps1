# 本物の Windows で、生の入力の登録がフックを止めるか、登録をやめれば戻るかを数える。
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

public static class Probe {
  [StructLayout(LayoutKind.Sequential)] struct Device { public ushort Page, Usage; public uint Flags; public IntPtr Target; }
  delegate IntPtr Hook(int code, IntPtr message, IntPtr data);
  [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterRawInputDevices(Device[] devices, uint count, uint size);
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookExW(int id, Hook hook, IntPtr module, uint thread);
  [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandleW(string name);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);

  static int calls;
  static readonly Hook Count = (code, message, data) => { calls++; return CallNextHookEx(IntPtr.Zero, code, message, data); };

  const ushort Mouse = 2, Keyboard = 6;
  const uint DevNotify = 0x2000, Remove = 1;

  static void Register(uint flags, IntPtr target, params ushort[] usages) {
    var devices = Array.ConvertAll(usages, usage => new Device { Page = 1, Usage = usage, Flags = flags, Target = target });
    var done = RegisterRawInputDevices(devices, (uint)devices.Length, (uint)Marshal.SizeOf(typeof(Device)));
    if (!done) Console.WriteLine("  RegisterRawInputDevices failed: " + Marshal.GetLastWin32Error());
  }

  // 製品と同じく、画面とは別のスレッドにフックを入れて、F9 を5回押す。
  static void Measure(string name, Action beforeHook = null) {
    calls = 0;
    var ready = new ManualResetEvent(false);
    var stop = false;
    var thread = new Thread(() => {
      if (beforeHook != null) beforeHook();
      var hook = SetWindowsHookExW(13, Count, GetModuleHandleW(null), 0);
      var timer = new System.Windows.Forms.Timer { Interval = 50 };
      timer.Tick += (s, e) => { ready.Set(); if (Volatile.Read(ref stop)) Application.ExitThread(); };
      timer.Start();
      Application.Run();
      UnhookWindowsHookEx(hook);
    });
    thread.SetApartmentState(ApartmentState.STA);
    thread.Start();
    ready.WaitOne();
    for (var i = 0; i < 5; i++) {
      keybd_event(0x78, 0, 0, UIntPtr.Zero); Pump(50);
      keybd_event(0x78, 0, 2, UIntPtr.Zero); Pump(50);
    }
    Pump(300);
    uint owner; GetWindowThreadProcessId(GetForegroundWindow(), out owner);
    Console.WriteLine(name + ": hook calls = " + calls + " / 10, foreground = " + (owner == System.Diagnostics.Process.GetCurrentProcess().Id));
    Volatile.Write(ref stop, true);
    thread.Join();
  }

  static void Pump(int milliseconds) {
    var end = Environment.TickCount + milliseconds;
    while (Environment.TickCount < end) { Application.DoEvents(); Thread.Sleep(5); }
  }

  public static void Run() {
    var form = new Form { Text = "probe", TopMost = true };
    form.Show(); form.Activate(); Pump(1000);
    Measure("1 no raw input");
    // tao がすることと同じ。
    Register(DevNotify, form.Handle, Mouse, Keyboard);
    Measure("2 raw input registered");
    // 製品の直し方と同じ。フックを入れるスレッドから、キーボードだけをやめる。
    Measure("3 keyboard removed on the hook thread", () => Register(Remove, IntPtr.Zero, Keyboard));
    Register(DevNotify, form.Handle, Mouse, Keyboard);
    Measure("4 registered again");
    Register(Remove, IntPtr.Zero, Mouse, Keyboard);
    Measure("5 both removed");
    form.Close();
  }
}
'@
[Probe]::Run()
