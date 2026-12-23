# Builds the release zips for RetroRPG Online 2 into tools\zips\output.
#   client.zip  <- client\                  (zip contains client\...; excludes node_modules)
#   shared.zip  <- shared\                  (zip contains shared\...)
#   web.zip     <- godot-client\build\web\  (zip contains web\...; excludes index.pck -- .htaccess serves index.pck.gz)
#   crazygames.zip <- godot-client\build\crazygames\  (zip contains crazygames\...; excludes index.pck -- .htaccess serves index.pck.gz)
#                    (the CrazyGames-hosted upload is build\crazygames-upload\ / build\crazygames-upload.zip, made by
#                    crazygames-package-*; it keeps index.pck, since CrazyGames' servers don't use the .htaccess)
#   game.zip    <- contents of gameserver\  (excludes node_modules, chat.log, console.log, package-lock.json, config.json)
#   user.zip    <- contents of userserver\  (excludes node_modules, config.json, console.log, package-lock.json, reject.log)
#
# Junctions/symlinks (e.g. the "shared" links made by link-shared-win.bat) are skipped,
# since shared is packaged separately in shared.zip.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path   # project root (script lives in tools\zips)
$OutDir = Join-Path $PSScriptRoot 'output'

function New-Zip {
    param(
        [string]$Source,          # folder to zip
        [string]$Destination,     # zip file path
        [string]$Prefix = '',     # folder name to put entries under inside the zip ('' = zip the contents)
        [string[]]$Exclude = @()  # file/folder names to skip (matched at any depth)
    )

    $Source = (Resolve-Path $Source).Path.TrimEnd('\')
    $Exclude += [IO.Path]::GetFileName($Destination)   # never zip the zip into itself

    if (Test-Path $Destination) { Remove-Item $Destination -Force }

    $zip = [IO.Compression.ZipFile]::Open($Destination, [IO.Compression.ZipArchiveMode]::Create)
    $count = 0
    try {
        $stack = New-Object System.Collections.Stack
        $stack.Push((Get-Item -LiteralPath $Source -Force))
        while ($stack.Count -gt 0) {
            $dir = $stack.Pop()
            $rel = $dir.FullName.Substring($Source.Length).TrimStart('\').Replace('\', '/')
            $entryDir = (@($Prefix, $rel) | Where-Object { $_ }) -join '/'
            if ($entryDir) { [void]$zip.CreateEntry("$entryDir/") }

            foreach ($item in Get-ChildItem -LiteralPath $dir.FullName -Force) {
                if ($Exclude -contains $item.Name) { continue }
                if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }  # skip junctions/symlinks
                if ($item.PSIsContainer) {
                    $stack.Push($item)
                } else {
                    $name = (@($entryDir, $item.Name) | Where-Object { $_ }) -join '/'
                    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                        $zip, $item.FullName, $name, [IO.Compression.CompressionLevel]::Optimal)
                    $count++
                }
            }
        }
    } finally {
        $zip.Dispose()
    }
    $size = '{0:N1} MB' -f ((Get-Item $Destination).Length / 1MB)
    Write-Host ("  {0,-28} {1,6} files  {2}" -f (Resolve-Path $Destination -Relative), $count, $size)
}

Push-Location $Root
try {
    New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
    Write-Host "Building zips in $OutDir"

    New-Zip -Source 'client' -Destination "$OutDir\client.zip" -Prefix 'client' `
        -Exclude 'node_modules'
    New-Zip -Source 'shared' -Destination "$OutDir\shared.zip" -Prefix 'shared'
    New-Zip -Source 'godot-client\build\web' -Destination "$OutDir\web.zip" -Prefix 'web' `
        -Exclude 'index.pck'   # served as index.pck.gz via .htaccess rewrite
    New-Zip -Source 'godot-client\build\crazygames' -Destination "$OutDir\crazygames.zip" -Prefix 'crazygames' `
        -Exclude 'index.pck'   # served as index.pck.gz via .htaccess rewrite

    New-Zip -Source 'gameserver' -Destination "$OutDir\gameserver.zip" `
        -Exclude 'node_modules', 'chat.log', 'console.log', 'package-lock.json', 'config.json'

    New-Zip -Source 'userserver' -Destination "$OutDir\userserver.zip" `
        -Exclude 'node_modules', 'config.json', 'console.log', 'package-lock.json', 'reject.log'

    Write-Host "Done."
} finally {
    Pop-Location
}
