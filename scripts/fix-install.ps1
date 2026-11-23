# 修正 Aime 安装位置：C:\Program -> C:\Program Files\Aime，并修复卸载注册项与快捷方式
$ErrorActionPreference = 'Stop'
$src = 'C:\Program'
$dst = 'C:\Program Files\Aime'

Get-Process | Where-Object { $_.Name -in @('Aime', 'electron') } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

if (-not (Test-Path (Join-Path $src 'Aime.exe'))) { throw 'C:\Program 下没有 Aime.exe，无需修复' }

# 目标目录可能残留空目录，先确保存在
New-Item -ItemType Directory -Path $dst -Force | Out-Null
robocopy $src $dst /E /MOVE /NFL /NDL /NJH /NJS /NP | Out-Null
if (Test-Path (Join-Path $dst 'Aime.exe')) {
  Remove-Item $src -Recurse -Force -ErrorAction SilentlyContinue
} else {
  throw '文件搬移失败'
}

# 修正卸载注册项
$key = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\ee8c7018-7303-59c2-a6f3-50d0f7adbbca'
if (Test-Path $key) {
  Set-ItemProperty -Path $key -Name 'UninstallString' -Value ('"' + $dst + '\Uninstall Aime.exe" /allusers')
  Set-ItemProperty -Path $key -Name 'QuietUninstallString' -Value ('"' + $dst + '\Uninstall Aime.exe" /allusers /S')
  Set-ItemProperty -Path $key -Name 'InstallLocation' -Value $dst
  Set-ItemProperty -Path $key -Name 'DisplayIcon' -Value ($dst + '\Aime.exe')
}

# 重建快捷方式
$ws = New-Object -ComObject WScript.Shell
$links = @(
  (Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) 'Aime.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Aime.lnk'),
  (Join-Path ([Environment]::GetFolderPath('CommonStartMenu')) 'Programs\Aime.lnk')
)
foreach ($lnk in $links) {
  $dir = Split-Path $lnk -Parent
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $s = $ws.CreateShortcut($lnk)
  $s.TargetPath = Join-Path $dst 'Aime.exe'
  $s.WorkingDirectory = $dst
  $s.IconLocation = (Join-Path $dst 'Aime.exe') + ',0'
  $s.Description = 'Aime — 装在电脑上的通用 AI Agent'
  $s.Save()
}

Write-Output 'FIXED'
