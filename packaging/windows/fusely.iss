; Fusely Setup. One installer for a first install and for an update:
; over an older Fusely it keeps the settings, the downloads and the history.
; It is also the file the app downloads for its silent update.

#ifndef PayloadDir
  #error PayloadDir must point to the Windows release staging folder.
#endif
#ifndef AppVersion
  #error AppVersion must match the version in tauri.conf.json.
#endif

[Setup]
AppId=Fusely.DownloadManager
AppName=Fusely
AppVersion={#AppVersion}
AppVerName=Fusely {#AppVersion}
AppPublisher=FUSORS
AppPublisherURL=https://fusors.top
AppSupportURL=https://fusors.top
#ifdef UpdateOnly
; The update installer replaces files in the installed folder without admin rights.
PrivilegesRequired=lowest
Uninstallable=no
; {app} comes from the InstallDir value the full Setup wrote.
DefaultDirName={reg:HKLM64\Software\Fusely\Setup,InstallDir|{autopf}\Fusely}
#else
PrivilegesRequired=admin
DefaultDirName={commonpf}\Fusely
#endif
DefaultGroupName=Fusely
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableWelcomePage=no
DisableReadyPage=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputBaseFilename=Fusely-{#AppVersion}-x64-Setup
SetupIconFile={#PayloadDir}\fusely.ico
UninstallDisplayIcon={app}\fusely.exe
UninstallDisplayName=Fusely
WizardStyle=modern dark includetitlebar
WizardBackColor=black
WizardImageBackColor=black
WizardSmallImageFile=wizard-small.bmp
WizardImageFile=wizard-image.bmp
WizardImageStretch=yes
WizardSizePercent=100
Compression=lzma2
SolidCompression=yes
#ifndef UpdateOnly
ChangesAssociations=yes
#endif
SetupLogging=yes

CloseApplications=yes
CloseApplicationsFilter=fusely.exe
RestartApplications=no
VersionInfoCompany=FUSORS
VersionInfoDescription=Fusely Setup
VersionInfoProductName=Fusely
VersionInfoVersion={#AppVersion}

[Messages]
SetupWindowTitle=Fusely {#AppVersion} Setup
WelcomeLabel1=Welcome to Fusely
WelcomeLabel2=This installs Fusely {#AppVersion} on this PC. Your downloads, settings and history stay as they are. Choose Next to continue.
ReadyLabel1=Setup is ready to install Fusely {#AppVersion}.
ReadyLabel2a=Choose Install to continue. Your downloads, settings and history will be kept.
ReadyLabel2b=Choose Install to continue. Your downloads, settings and history will be kept.
ButtonInstall=&Install
FinishedHeadingLabel=Fusely is ready
FinishedLabel=Fusely {#AppVersion} is installed. Choose Finish to close Setup. Start Fusely from the Start menu at any time.
FinishedLabelNoIcons=Fusely {#AppVersion} is installed. Choose Finish to close Setup. Start Fusely from the Start menu at any time.

[Files]
Source: "{#PayloadDir}\fusely.exe"; DestDir: "{app}"; Flags: ignoreversion
; The GNU build loads WebView2 from this DLL; the MSVC build has it inside fusely.exe, so
; the file is skipped when the payload has none.
Source: "{#PayloadDir}\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "{#PayloadDir}\fusely-native-host.exe"; DestDir: "{app}"; Flags: ignoreversion restartreplace; Check: HostNeedsUpdate
Source: "{#PayloadDir}\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PayloadDir}\THIRD_PARTY.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#PayloadDir}\extension\*"; DestDir: "{app}\extension"; Flags: ignoreversion recursesubdirs createallsubdirs
; Video tools ship with the Setup so a fresh install can download videos at once.
Source: "{#PayloadDir}\tools\*"; DestDir: "{app}\tools"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "README-extension.txt"; DestDir: "{app}\extension"; DestName: "README.txt"; Flags: ignoreversion

#ifndef UpdateOnly
[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Icons]
Name: "{autoprograms}\Fusely"; Filename: "{app}\fusely.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Fusely"; Filename: "{app}\fusely.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Registry]
Root: HKA; Subkey: "Software\Classes\Fusely.Magnet"; ValueType: string; ValueData: "Magnet link"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Fusely.Magnet"; ValueType: string; ValueName: "URL Protocol"
Root: HKA; Subkey: "Software\Classes\Fusely.Magnet\DefaultIcon"; ValueType: string; ValueData: "{app}\fusely.exe,0"
Root: HKA; Subkey: "Software\Classes\Fusely.Magnet\shell\open\command"; ValueType: string; ValueData: """{app}\fusely.exe"" ""%1"""
Root: HKA; Subkey: "Software\Classes\Fusely.Torrent"; ValueType: string; ValueData: "BitTorrent file"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Fusely.Torrent\DefaultIcon"; ValueType: string; ValueData: "{app}\fusely.exe,0"
Root: HKA; Subkey: "Software\Classes\Fusely.Torrent\shell\open\command"; ValueType: string; ValueData: """{app}\fusely.exe"" ""%1"""
Root: HKA; Subkey: "Software\Classes\.torrent\OpenWithProgids"; ValueType: string; ValueName: "Fusely.Torrent"; Flags: uninsdeletevalue
Root: HKA; Subkey: "Software\Fusely\Capabilities"; ValueType: string; ValueName: "ApplicationName"; ValueData: "Fusely"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Fusely\Capabilities"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "Download manager for files, videos and torrents"
Root: HKA; Subkey: "Software\Fusely\Capabilities"; ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\fusely.exe,0"
Root: HKA; Subkey: "Software\Fusely\Capabilities\URLAssociations"; ValueType: string; ValueName: "magnet"; ValueData: "Fusely.Magnet"
Root: HKA; Subkey: "Software\Fusely\Capabilities\FileAssociations"; ValueType: string; ValueName: ".torrent"; ValueData: "Fusely.Torrent"
Root: HKA; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "Fusely"; ValueData: "Software\Fusely\Capabilities"; Flags: uninsdeletevalue
; Where the non-admin update installer finds the installed folder.
Root: HKA; Subkey: "Software\Fusely\Setup"; ValueType: string; ValueName: "InstallDir"; ValueData: "{app}"; Flags: uninsdeletekey
#endif

[Run]
; Write access for the installing user's group, so the app's silent update can replace files
; here without an admin prompt. The non-admin update installer cannot change rights.
Filename: "{sys}\icacls.exe"; Parameters: """{app}"" /grant *S-1-5-32-545:(OI)(CI)M /T /C /Q"; Flags: runhidden waituntilterminated; Check: IsAdmin
#ifndef UpdateOnly
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "{code:StartupParameters}"; Check: FreshInstall; Flags: runasoriginaluser runhidden waituntilterminated
#endif
Filename: "{app}\fusely-native-host.exe"; Parameters: "register"; Flags: runasoriginaluser runhidden waituntilterminated
Filename: "{app}\fusely.exe"; Description: "Launch Fusely"; Flags: runasoriginaluser postinstall nowait skipifsilent
; A silent update (started by the app itself) starts the new version again, in the tray.
Filename: "{app}\fusely.exe"; Parameters: "--background"; Flags: runasoriginaluser postinstall nowait; Check: WizardSilent

#ifndef UpdateOnly
[UninstallRun]
Filename: "{app}\fusely-native-host.exe"; Parameters: "unregister"; RunOnceId: "RemoveFuselyHost"; Flags: runhidden waituntilterminated skipifdoesntexist
#endif

[Code]
const
  RunKey = 'Software\Microsoft\Windows\CurrentVersion\Run';
  WebView2Key = 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  // The small Microsoft downloader. It fetches and installs the right WebView2 build,
  // so the Setup no longer carries the 300 MB offline installer.
  WebView2Url = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';
  WebView2BaseName = 'MicrosoftEdgeWebView2Setup.exe';
  WebView2WaitMs = 900000;

var
  RaisedWizard: Boolean;
  WasInstalled: Boolean;
  Brand: TNewStaticText;
  DownloadPage: TDownloadWizardPage;
  InstallPage: TOutputMarqueeProgressWizardPage;

function RaiseSetupWindow(Wnd: HWND): Boolean;
  external 'SetForegroundWindow@user32.dll stdcall';
function SetupWindowPos(Wnd, InsertAfter: HWND; X, Y, W, H: Integer; Flags: Cardinal): Boolean;
  external 'SetWindowPos@user32.dll stdcall';

function HostNeedsUpdate: Boolean;
var
  Path: String;
begin
  Path := ExpandConstant('{app}\fusely-native-host.exe');
  Result := True;
  if FileExists(Path) then
    try
      Result := CompareText(GetSHA256OfFile(Path), '{#GetSHA256OfFile(PayloadDir + "\fusely-native-host.exe")}') <> 0;
    except
      Result := True;
    end;
end;

function FreshInstall: Boolean;
begin
  Result := not WasInstalled;
end;

{ DESIGN.md: black window, one red accent line, Inter or the Segoe UI fallback. }
// {app} cannot be expanded before the directory page, so the chosen folder is used.
function FuselyAlreadyInstalled: Boolean;
var
  Dir: String;
begin
  Dir := WizardDirValue;
  Result := (Dir <> '') and FileExists(AddBackslash(Dir) + 'fusely.exe');
end;

procedure InitializeWizard;
begin
  Brand := TNewStaticText.Create(WizardForm);
  Brand.Parent := WizardForm;
  Brand.Font.Style := [fsBold];
  Brand.Font.Color := $006352FF; // --accent #ff5263
  Brand.Caption := 'FUSELY   /   {#AppVersion}';
  Brand.Left := ScaleX(16);
  Brand.Top := WizardForm.NextButton.Top + (WizardForm.NextButton.Height - Brand.Height) div 2;
  Brand.BringToFront;
  WizardForm.PageNameLabel.Font.Color := $00F4EEEC;      // --text-primary #eceef4
  WizardForm.FinishedHeadingLabel.Font.Color := $00F4EEEC;
  WizardForm.WelcomeLabel1.Font.Color := $00F4EEEC;
  WizardForm.WelcomeLabel2.Font.Color := $00B5A7A3;      // --text-secondary #a3a7b5
  WizardForm.FinishedLabel.Font.Color := $00B5A7A3;
  WizardForm.PageDescriptionLabel.Font.Color := $00B5A7A3;
  if not WizardSilent then
  begin
    DownloadPage := CreateDownloadPage('Microsoft Edge WebView2 Runtime',
      'Fusely shows its window with the Microsoft Edge WebView2 Runtime, and this PC does not have it yet. Setup downloads the runtime from Microsoft now.',
      nil);
    DownloadPage.ShowBaseNameInsteadOfUrl := True;
    InstallPage := CreateOutputMarqueeProgressPage('Installing the Microsoft Edge WebView2 Runtime',
      'Microsoft is installing the runtime on this PC. This can take a minute. Setup continues by itself when it is done.');
  end;
end;

function CanAskFusely: Boolean;
var
  Hi, Lo: Cardinal;
begin
  Result := False;
  if CompareText(ExpandConstant('{app}'), ExpandConstant('{autopf}\Fusely')) <> 0 then Exit;
  if not CheckForMutexes('dev.fusely.manager-sim') then Exit;
  if GetVersionNumbers(ExpandConstant('{app}\fusely.exe'), Hi, Lo) then
    Result := Hi >= $00050001;
end;

procedure CurPageChanged(Page: Integer);
begin
  if not WizardSilent and not RaisedWizard then begin
    RaisedWizard := True;
    // Keep the window size and position. Drop topmost immediately after showing.
    SetupWindowPos(WizardForm.Handle, -1, 0, 0, 0, 0, $0043);
    SetupWindowPos(WizardForm.Handle, -2, 0, 0, 0, 0, $0003);
    RaiseSetupWindow(WizardForm.Handle);
  end;
  if Page = wpReady then begin
    WasInstalled := FuselyAlreadyInstalled;
    if WasInstalled then
      WizardForm.NextButton.Caption := '&Update'
    else
      WizardForm.NextButton.Caption := '&Install';
    if CanAskFusely then begin
      WizardForm.NextButton.Caption := '&Close and update';
      WizardForm.ReadyLabel.Caption := 'Fusely is running. Choose Close and update to save the download progress and close Fusely for you.';
    end;
  end;
end;

function NextButtonClick(Page: Integer): Boolean;
var
  Code, N: Integer;
begin
  Result := True;
  if (Page = wpReady) and not WizardSilent and CanAskFusely then begin
    if ExecAsOriginalUser(ExpandConstant('{app}\fusely.exe'), '--exit-for-update',
      ExpandConstant('{app}'), SW_HIDE, ewNoWait, Code) then
      for N := 1 to 50 do begin
        if not CheckForMutexes('dev.fusely.manager-sim') then Break;
        Sleep(100);
      end;
  end;
end;

{ Run in the original user's profile, even when Setup elevated using another account. }
function StartupParameters(Param: String): String;
var
  AppExe: String;
begin
  AppExe := ExpandConstant('{app}\fusely.exe');
  StringChangeEx(AppExe, '''', '''''', True);
  Result := '-NoProfile -NonInteractive -Command "' +
    '$ErrorActionPreference = ''Stop''; ' +
    '$key = ''HKCU:\' + RunKey + '''; ' +
    '$quote = [string][char]34; ' +
    'if (!(Test-Path -LiteralPath $key)) { New-Item -Path $key | Out-Null }; ' +
    'New-ItemProperty -LiteralPath $key -Name Fusely -PropertyType String ' +
    '-Value ($quote + ''' + AppExe + ''' + $quote + '' --background'') -Force | Out-Null"';
end;

function MachineWebView2Present(const Root: Integer): Boolean;
var
  Version: String;
  RelativeExe: String;
begin
  Result := False;
  if RegQueryStringValue(Root, WebView2Key, 'pv', Version)
    and (Version <> '') and (Version <> '0.0.0.0') then
  begin
    RelativeExe := '\Microsoft\EdgeWebView\Application\' + Version + '\msedgewebview2.exe';
    Result := FileExists(ExpandConstant('{commonpf32}') + RelativeExe)
      or FileExists(ExpandConstant('{commonpf64}') + RelativeExe);
  end;
end;

function HasWebView2(): Boolean;
begin
  Result := MachineWebView2Present(HKLM32) or MachineWebView2Present(HKLM64);
end;

function WebView2DownloaderPath: String;
begin
  Result := ExpandConstant('{tmp}\') + WebView2BaseName;
end;

{ Downloads the Microsoft downloader. Shows its own progress page, or none when silent. }
function GetWebView2Downloader: Boolean;
var
  Error: String;
begin
  Result := False;
  if WizardSilent then
  begin
    try
      DownloadTemporaryFile(WebView2Url, WebView2BaseName, '', nil);
      Result := True;
    except
      Log('WebView2 download failed: ' + GetExceptionMessage);
    end;
    Exit;
  end;
  DownloadPage.Clear;
  DownloadPage.Add(WebView2Url, WebView2BaseName, '');
  DownloadPage.Show;
  try
    try
      DownloadPage.Download;
      Result := True;
    except
      Error := Format('%s: %s', [DownloadPage.LastBaseNameOrUrl, GetExceptionMessage]);
      Log('WebView2 download failed: ' + Error);
    end;
  finally
    DownloadPage.Hide;
  end;
end;

{ Runs the Microsoft downloader, which installs the runtime, and waits for it.
  Returns True when it ran to the end. }
function RunWebView2Installer: Boolean;
var
  Script, CodeFile, Text, Installer: String;
  Code, Ticks: Integer;
begin
  Result := False;
  Installer := WebView2DownloaderPath;
  Script := ExpandConstant('{tmp}\fusely-webview2.cmd');
  CodeFile := ExpandConstant('{tmp}\fusely-webview2.code');
  DeleteFile(CodeFile);
  Text := '@echo off' + #13#10 +
    'start "" /wait "' + Installer + '" /silent /install' + #13#10 +
    '>"' + CodeFile + '" echo %ERRORLEVEL%';
  if not SaveStringToFile(Script, Text, False) then Exit;

  if not Exec(ExpandConstant('{cmd}'), '/C "' + Script + '"', '', SW_HIDE, ewNoWait, Code) then
    Exit;

  Result := False;
  Ticks := 0;
  while (Ticks < WebView2WaitMs div 250) do
  begin
    if FileExists(CodeFile) or HasWebView2() then
    begin
      Result := True;
      Break;
    end;
    Sleep(250);
    Ticks := Ticks + 1;
    if InstallPage <> nil then
    begin
      InstallPage.Animate;
      WizardForm.Refresh;
    end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  WasInstalled := FuselyAlreadyInstalled;
  if HasWebView2() then
    Exit;

  if not GetWebView2Downloader then
  begin
    Result := 'Microsoft Edge WebView2 Runtime is not on this PC, and Setup could not download it.' + #13#10#13#10 +
      'Check the internet connection, then run Fusely Setup again. You can also install the runtime ' +
      'from https://developer.microsoft.com/microsoft-edge/webview2/ and run Setup after that.';
    Exit;
  end;

  if InstallPage <> nil then
  begin
    InstallPage.Show;
    try
      InstallPage.SetText('Installing the Microsoft Edge WebView2 Runtime', 'Microsoft is installing the runtime on this PC. This can take a minute.');
      InstallPage.Animate;
      WizardForm.Refresh;
      RunWebView2Installer;
    finally
      InstallPage.Hide;
    end;
  end
  else
    RunWebView2Installer;

  if HasWebView2() then
    Exit;

  Result := 'Microsoft Edge WebView2 Runtime is not on this PC, and Setup could not install it.' + #13#10#13#10 +
    'Install the runtime from https://developer.microsoft.com/microsoft-edge/webview2/ and run Fusely Setup again.';
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
var
  Command: String;
begin
  if (Step = usUninstall) and RegQueryStringValue(HKCU, RunKey, 'Fusely', Command)
    and (CompareText(Command, '"' + ExpandConstant('{app}\fusely.exe') + '" --background') = 0) then
    RegDeleteValue(HKCU, RunKey, 'Fusely');
end;
