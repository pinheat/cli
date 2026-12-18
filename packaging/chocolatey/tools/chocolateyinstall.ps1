$ErrorActionPreference = 'Stop'
$toolsDir = Split-Path -Parent $MyInvocation.MyCommand.Definition

# nodejs-lts may have been installed a moment ago as a dependency: reload PATH to find node.exe.
Update-SessionEnvironment
$node = (Get-Command node.exe).Source

Install-BinFile -Name 'pinheat' -Path $node -Command "`"$toolsDir\pinheat\cli.js`""
