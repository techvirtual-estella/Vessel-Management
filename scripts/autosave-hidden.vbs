Option Explicit

Dim shell, cmd, rc
Set shell = CreateObject("WScript.Shell")
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ""C:\Users\estel\vessel-portal\scripts\autosave.ps1"""
rc = shell.Run(cmd, 0, True)
WScript.Quit rc
