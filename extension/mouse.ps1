param([ValidateSet('record','play')] [string]$Mode)
$ErrorActionPreference='Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class CaelumMouse {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int v);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint data,UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  public static uint Active() { uint pid; GetWindowThreadProcessId(GetForegroundWindow(),out pid); return pid; }
  public static bool Down(int key) { return GetAsyncKeyState(key)<0; }
}
'@
[void][CaelumMouse]::SetProcessDPIAware()
if ($Mode -eq 'record') {
    $steps = [Collections.Generic.List[object]]::new()
    $point = New-Object CaelumMouse+Point
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $previous = $false
    $last = 0
    while ($clock.Elapsed.TotalSeconds -lt 120 -and $steps.Count -lt 80) {
        if ([CaelumMouse]::Down(27)) {break}
        $down=[CaelumMouse]::Down(1)
        if ($down -and !$previous) {
            [void][CaelumMouse]::GetCursorPos([ref]$point)
            $now=$clock.ElapsedMilliseconds
            $steps.Add(@{x=$point.X;y=$point.Y;delay=[Math]::Min([long]10000,($now-$last))})
            $last=$now
        }
        $previous=$down
        Start-Sleep -Milliseconds 15
    }
    ConvertTo-Json -InputObject $steps.ToArray() -Compress
} else {
    $steps=ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
    foreach($step in $steps) {
        $clock=[Diagnostics.Stopwatch]::StartNew()
        while($clock.ElapsedMilliseconds -lt [Math]::Max(120,[int]$step.delay)){
            if ([CaelumMouse]::Down(27)) {exit 2}
            Start-Sleep -Milliseconds 15
        }
        if ([CaelumMouse]::Down(27)) {exit 2}
        if (![CaelumMouse]::SetCursorPos($step.x,$step.y)) {throw 'Cursor unavailable'}
        [CaelumMouse]::mouse_event(6,0,0,0,[UIntPtr]::Zero)
    }
}
