# Builds the tablet APK. Needs a JDK 17 and the Android SDK; see README.md.
param([string]$Tools = 'D:\AndroidDev')
$ErrorActionPreference = 'Stop'
$env:JAVA_HOME = "$Tools\jdk"
$env:ANDROID_HOME = "$Tools\sdk"
$env:ANDROID_USER_HOME = "$Tools\android-home"
$env:GRADLE_USER_HOME = "$Tools\gradle-home"
Push-Location $PSScriptRoot
try {
    & .\gradlew.bat testDebugUnitTest assembleRelease
    if ($LASTEXITCODE -ne 0) { throw "Gradle failed ($LASTEXITCODE)" }
    Write-Host "APK: $PSScriptRoot\app\build\outputs\apk\release\app-release.apk"
} finally { Pop-Location }
