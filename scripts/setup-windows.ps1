$ErrorActionPreference = 'Stop'

function Invoke-SetupCommand {
    param([string]$Executable, [string[]]$Arguments, [string]$Step)

    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Step failed (exit code $LASTEXITCODE). See the output above and run setup-windows.bat again."
    }
}

function Test-Python {
    param([string]$Executable, [string]$Check)

    $ErrorActionPreference = 'SilentlyContinue'
    if (-not $Executable -or -not (Test-Path -LiteralPath $Executable -PathType Leaf)) {
        return $false
    }
    $probe = 'import sys, sysconfig, ssl; assert (3, 11) <= sys.version_info[:2] <= (3, 14); assert sysconfig.get_platform() == ''win-amd64''; assert not sysconfig.get_config_var(''Py_GIL_DISABLED''); '
    & $Executable -I -c ($probe + $Check) *> $null
    return ($LASTEXITCODE -eq 0)
}

function Find-Python {
    param([string]$ManagedPython)

    $candidates = @($ManagedPython)
    $candidates += @(Get-Command python.exe -CommandType Application -All -ErrorAction SilentlyContinue |
        Where-Object { $_.Source -notlike "$env:LOCALAPPDATA\Microsoft\WindowsApps\*" } |
        Select-Object -ExpandProperty Source)
    foreach ($hive in @('HKCU:', 'HKLM:')) {
        foreach ($minor in @(14, 13, 12, 11)) {
            $registration = Get-ItemProperty -LiteralPath "$hive\Software\Python\PythonCore\3.$minor\InstallPath" -ErrorAction SilentlyContinue
            if ($registration.ExecutablePath) {
                $candidates += $registration.ExecutablePath
            } elseif ($registration.'(default)') {
                $candidates += (Join-Path $registration.'(default)' 'python.exe')
            }
        }
    }
    foreach ($candidate in ($candidates | Select-Object -Unique)) {
        if (Test-Python $candidate 'import venv, ensurepip; assert sys.prefix == sys.base_prefix') {
            return $candidate
        }
    }
}

function Get-NodeRuntime {
    param([string]$Directory)

    $ErrorActionPreference = 'SilentlyContinue'
    $node = Join-Path $Directory 'node.exe'
    $npm = Join-Path $Directory 'node_modules\npm\bin\npm-cli.js'
    if ((Test-Path -LiteralPath $node -PathType Leaf) -and (Test-Path -LiteralPath $npm -PathType Leaf)) {
        $version = & $node --version 2>$null
        if ($LASTEXITCODE -eq 0 -and $version -match '^v(\d+)\.\d+\.\d+$' -and [int]$Matches[1] -ge 22) {
            & $node $npm --version *> $null
            if ($LASTEXITCODE -eq 0) {
                return @{ Node = $node; Npm = $npm; Version = $version }
            }
        }
    }
}

function Move-OldDirectory {
    param([string]$Directory)

    if (Test-Path -LiteralPath $Directory) {
        $backup = Join-Path $runtime ('.old-' + (Split-Path -Leaf $Directory) + '-' + [guid]::NewGuid())
        Move-SetupDirectory $Directory $backup
        Write-Host "Previous files were moved to $backup"
    }
}

function Move-SetupDirectory {
    param([string]$Source, [string]$Destination)

    $sourcePath = (Resolve-Path -LiteralPath $Source).ProviderPath
    $destinationPath = [IO.Path]::GetFullPath($Destination)
    $projectPrefix = $root.TrimEnd('\') + '\'
    if (-not $sourcePath.StartsWith($projectPrefix, [StringComparison]::OrdinalIgnoreCase) -or
        -not $destinationPath.StartsWith($projectPrefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'The setup folder is outside the project directory.'
    }
    [IO.Directory]::Move($sourcePath, $destinationPath)
}

function Install-Runtime {
    param([string]$Uri, [string]$Sha256, [string]$Destination, [string]$ArchiveFolder)

    $ProgressPreference = 'SilentlyContinue'
    $staging = [IO.Directory]::CreateDirectory((Join-Path $runtime ('.download-' + [guid]::NewGuid()))).FullName
    try {
        $archive = Join-Path $staging 'runtime.zip'
        Write-Host "Downloading $Uri"
        Invoke-WebRequest -UseBasicParsing -Uri $Uri -OutFile $archive -TimeoutSec 300
        if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $Sha256) {
            throw "The downloaded file failed its SHA-256 check. Run setup-windows.bat again."
        }
        $extracted = Join-Path $staging 'extracted'
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, $extracted)
        if ($ArchiveFolder) {
            $extracted = Join-Path $extracted $ArchiveFolder
        }
        Move-OldDirectory $Destination
        Move-SetupDirectory $extracted $Destination
    } finally {
        $resolvedStaging = (Resolve-Path -LiteralPath $staging).ProviderPath
        if ($resolvedStaging.StartsWith($runtime + '\.download-', [StringComparison]::OrdinalIgnoreCase)) {
            Remove-Item -LiteralPath $resolvedStaging -Recurse -Force
        }
    }
}

$root = (Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).ProviderPath
$frontend = Join-Path $root 'frontend'
$runtime = Join-Path $root 'runtime'
$requirements = Join-Path $root 'requirements.txt'
$packageLock = Join-Path $frontend 'package-lock.json'
$lock = $null

try {
    $windows = [Environment]::OSVersion.Version
    $architecture = $env:PROCESSOR_ARCHITECTURE
    if ($env:PROCESSOR_ARCHITEW6432) { $architecture = $env:PROCESSOR_ARCHITEW6432 }
    if ($windows.Major -lt 10 -or ($architecture -ne 'AMD64' -and
        ($architecture -ne 'ARM64' -or $windows.Build -lt 22000))) {
        throw 'Use Windows 10 or 11 x64, or Windows 11 ARM64 with x64 emulation.'
    }
    if (-not (Test-Path -LiteralPath $requirements -PathType Leaf) -or
        -not (Test-Path -LiteralPath $packageLock -PathType Leaf)) {
        throw 'Extract the entire source ZIP before running setup-windows.bat.'
    }

    [void][IO.Directory]::CreateDirectory($runtime)
    try {
        $lock = [IO.File]::Open((Join-Path $runtime 'setup.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    } catch [IO.IOException] {
        throw 'Could not lock the setup folder. Close any other setup window and try again.'
    }

    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $env:PYTHONUTF8 = '1'
    $env:NODE_USE_SYSTEM_CA = '1'
    $env:NEXT_TELEMETRY_DISABLED = '1'
    $env:EFA_BACKEND_ORIGIN = 'http://127.0.0.1:8765'

    Write-Host '[1/4] Checking Python'
    $venv = Join-Path $root '.venv'
    $python = Join-Path $venv 'Scripts\python.exe'
    if (-not (Test-Python $python 'import ensurepip; assert sys.prefix != sys.base_prefix')) {
        $pythonDirectory = Join-Path $runtime 'python-base'
        $managedPython = Join-Path $pythonDirectory 'python.exe'
        $basePython = Find-Python $managedPython
        if (-not $basePython) {
            # Full x64 runtime from the Python 3.14.10 Windows release manifest.
            Install-Runtime -Uri 'https://www.python.org/ftp/python/3.14.10/python-3.14.10-amd64.zip' `
                -Sha256 'cc28026a650970cc1570bb127312f1f9634eb67abfe157ae6ca1acbbc627d091' `
                -Destination $pythonDirectory
            $basePython = $managedPython
        }
        Move-OldDirectory $venv
        Invoke-SetupCommand $basePython @('-I', '-m', 'venv', $venv) 'Creating the Python environment'
    }
    & $python --version

    Write-Host '[2/4] Checking Python packages'
    if (-not (Test-Python $python 'import pip')) {
        Invoke-SetupCommand $python @('-I', '-m', 'ensurepip', '--upgrade') 'Restoring pip'
    }
    Invoke-SetupCommand $python @('-I', '-m', 'pip', 'install', '--disable-pip-version-check', '--only-binary=:all:', '-r', $requirements) 'Installing Python packages'
    & $python -I -m uvicorn --version
    if ($LASTEXITCODE -ne 0) {
        $uvicornVersion = & $python -I -c "from importlib.metadata import version; print(version('uvicorn'))"
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the installed Uvicorn version.' }
        Invoke-SetupCommand $python @('-I', '-m', 'pip', 'install', '--disable-pip-version-check', '--only-binary=:all:', '--force-reinstall', '--no-deps', "uvicorn==$uvicornVersion") 'Restoring Uvicorn'
        Invoke-SetupCommand $python @('-I', '-m', 'uvicorn', '--version') 'Checking the restored Uvicorn launcher'
    }
    Invoke-SetupCommand $python @('-I', '-m', 'pip', 'check') 'Checking Python packages'
    $appCheck = 'import sys; sys.path[:0] = sys.argv[1:]; from app import app'
    Invoke-SetupCommand $python @('-I', '-c', $appCheck, (Join-Path $root 'backend'), $root) 'Loading the backend application'

    Write-Host '[3/4] Checking Node.js and frontend packages'
    $nodeDirectory = Join-Path $runtime 'node'
    $nodeRuntime = Get-NodeRuntime $nodeDirectory
    if (-not $nodeRuntime -and -not (Test-Path -LiteralPath (Join-Path $nodeDirectory 'node.exe'))) {
        $command = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue
        if ($command) {
            $nodeRuntime = Get-NodeRuntime (Split-Path -Parent $command.Source)
        }
    }
    if (-not $nodeRuntime) {
        Install-Runtime -Uri 'https://nodejs.org/dist/v24.23.0/node-v24.23.0-win-x64.zip' `
            -Sha256 '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772' `
            -Destination $nodeDirectory -ArchiveFolder 'node-v24.23.0-win-x64'
        $nodeRuntime = Get-NodeRuntime $nodeDirectory
        if (-not $nodeRuntime) { throw 'The downloaded Node.js runtime could not start.' }
    }
    Write-Host "Node.js $($nodeRuntime.Version)"
    $env:Path = (Split-Path -Parent $nodeRuntime.Node) + ';' + $env:Path

    Push-Location -LiteralPath $frontend
    try {
        $dependencyStamp = 'node_modules\.efa-setup'
        $packageHash = (Get-FileHash -LiteralPath 'package.json').Hash
        $lockHash = (Get-FileHash -LiteralPath $packageLock).Hash
        $nodeArch = & $nodeRuntime.Node -p 'process.arch'
        $dependencyKey = "$packageHash/$lockHash/$nodeArch/$($nodeRuntime.Version)"
        $installedKey = Get-Content -LiteralPath $dependencyStamp -ErrorAction SilentlyContinue
        $nextCommand = '.\node_modules\.bin\next.cmd'
        $packagesReady = $false
        if ($installedKey -eq $dependencyKey -and (Test-Path -LiteralPath $nextCommand -PathType Leaf)) {
            $packagesReady = & {
                $ErrorActionPreference = 'SilentlyContinue'
                & $nextCommand --version *> $null
                if ($LASTEXITCODE -ne 0) { return $false }
                & $nodeRuntime.Node $nodeRuntime.Npm ls --all --offline --include=dev *> $null
                $LASTEXITCODE -eq 0
            }
        }
        if (-not $packagesReady) {
            Invoke-SetupCommand $nodeRuntime.Node @($nodeRuntime.Npm, 'ci', '--include=dev', '--include=optional', '--bin-links=true', '--no-audit', '--no-fund') 'Installing frontend packages'
            Invoke-SetupCommand $nextCommand @('--version') 'Checking the installed Next.js launcher'
            Set-Content -LiteralPath $dependencyStamp -Value $dependencyKey -Encoding ASCII
        }

        Write-Host '[4/4] Building the web application'
        Invoke-SetupCommand $nodeRuntime.Node @($nodeRuntime.Npm, 'run', 'build') 'Building the frontend'
    } finally {
        Pop-Location
    }
    Write-Host "Setup complete. Open the analyzer's launch .bat file in the project folder."
} catch {
    [Console]::Error.WriteLine("Setup failed: $($_.Exception.Message)")
    exit 1
} finally {
    if ($lock) { $lock.Dispose() }
}
