import { Device, HardwareComponentLink } from '../types';

export type AssetSerialPattern = 'pc_room_seq' | 'host_year' | 'due_pc';

export function extractRoomCode(room?: string): string {
  if (!room || !room.trim()) return 'CSVC';
  const cleaned = room
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/^(phong\s+hoc|phong|p\.?|giang\s+duong|gd)\s*/i, '')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toUpperCase();
  return cleaned.slice(0, 12) || 'CSVC';
}

function isUsableBiosSerial(val?: string): boolean {
  if (!val) return false;
  const normalized = val.trim().toLowerCase();
  if (!normalized || normalized.length < 4) return false;
  return !/^(to be filled|default string|system serial number|none|n\/a|not specified|0+)$/i.test(normalized);
}

/**
 * Deterministic short hardware fingerprint derived from BIOS/Board Serial, Mainboard, Hostname, and CPU.
 */
export function computeHardwareFingerprint(hw: Partial<HardwareComponentLink>): string {
  const biosClean = isUsableBiosSerial(hw.biosSerial)
    ? hw.biosSerial!.trim().toUpperCase().replace(/\s+/g, '')
    : '';
  const mbClean = (hw.mainboard || '').trim().toUpperCase().replace(/\s+/g, '');
  const hostClean = (hw.hostname || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const cpuClean = (hw.cpu || '').trim().toUpperCase().replace(/\s+/g, '');

  const seed = [biosClean, mbClean, hostClean, cpuClean].filter(Boolean).join('|');
  if (!seed) return '';

  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const tagSource = biosClean || hostClean;
  const tail = tagSource.length >= 4 ? `-${tagSource.replace(/[^A-Z0-9]/g, '').slice(-4)}` : '';
  return `HW-${hex}${tail}`;
}

/**
 * Computes the next available machine sequence number (STT máy) in a given room.
 */
export function getNextMachineSeqInRoom(params: {
  room?: string;
  devices: Device[];
  excludeDeviceId?: string | null;
  preferredSeq?: number;
}): number {
  const roomCode = extractRoomCode(params.room);
  const usedSeqs = new Set<number>();
  const prefixRegex = new RegExp(`^(?:PC|TB)-${roomCode}-(\\d+)$`, 'i');

  for (const dev of params.devices) {
    if (params.excludeDeviceId && dev.id === params.excludeDeviceId) continue;
    const match = dev.serialNumber.trim().match(prefixRegex);
    if (match && match[1]) {
      const n = parseInt(match[1], 10);
      if (!Number.isNaN(n) && n > 0) usedSeqs.add(n);
    }
  }

  if (params.preferredSeq && params.preferredSeq > 0 && !usedSeqs.has(params.preferredSeq)) {
    return params.preferredSeq;
  }

  let next = 1;
  while (usedSeqs.has(next)) {
    next++;
  }
  return next;
}

/**
 * Generates a unique, collision-free serial/asset code.
 * Default pattern ('pc_room_seq'): PC-<Mã phòng>-<STT máy> (e.g., PC-A101-01, PC-LAB02-05).
 */
export function buildDesktopAssetSerial(params: {
  category?: string;
  room?: string;
  hostname?: string;
  biosSerial?: string;
  machineSeq?: number;
  existingSerials: string[];
  pattern?: AssetSerialPattern;
}): string {
  const used = new Set(params.existingSerials.map((s) => s.trim().toLowerCase()).filter(Boolean));
  const year = new Date().getFullYear();
  const isPc =
    !params.category ||
    params.category.toLowerCase().includes('máy tính') ||
    params.category.toLowerCase().includes('pc');
  const typePrefix = isPc ? 'PC' : 'TB';

  const roomCode = extractRoomCode(params.room);
  const hostToken = extractRoomCode(params.hostname || '').slice(0, 8);
  const biosToken = isUsableBiosSerial(params.biosSerial)
    ? params.biosSerial!.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(-4)
    : '';
  const hwTag = biosToken || (hostToken !== 'CSVC' ? hostToken : '');
  const pattern = params.pattern || 'pc_room_seq';

  let base = `${typePrefix}-${roomCode}`;
  if (pattern === 'host_year' && hwTag) {
    base = `DUE-${typePrefix}-${year}-${hwTag}`;
  } else if (pattern === 'due_pc') {
    base = `DUE-${typePrefix}-${roomCode}-${hwTag || year}`;
  }

  const startSeq = params.machineSeq && params.machineSeq > 0 ? params.machineSeq : 1;
  for (let seq = startSeq; seq <= 999; seq++) {
    const seqStr = seq < 100 ? String(seq).padStart(2, '0') : String(seq);
    const candidate = `${base}-${seqStr}`;
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
  }

  return `${base}-${Date.now().toString().slice(-4)}`;
}

/**
 * Formats structured hardware components into human-readable specs lines
 * for QR stickers, device list display, and CSV export.
 */
export function formatHardwareSpecsSummary(hw: Partial<HardwareComponentLink>): string {
  const lines: string[] = [];
  if (hw.cpu?.trim()) lines.push(`• CPU: ${hw.cpu.trim()}`);
  if (hw.ram?.trim()) lines.push(`• RAM: ${hw.ram.trim()}`);
  if (hw.mainboard?.trim()) lines.push(`• Mainboard: ${hw.mainboard.trim()}`);
  if (hw.storage?.trim()) lines.push(`• Ổ cứng: ${hw.storage.trim()}`);
  if (hw.gpu?.trim()) lines.push(`• GPU: ${hw.gpu.trim()}`);
  if (hw.hostname?.trim()) lines.push(`• Tên máy: ${hw.hostname.trim()}`);
  if (hw.biosSerial?.trim()) lines.push(`• Serial BIOS/Main: ${hw.biosSerial.trim()}`);
  if (hw.os?.trim()) lines.push(`• HĐH: ${hw.os.trim()}`);
  if (hw.hardwareFingerprint?.trim()) lines.push(`• Mã liên kết phần cứng: ${hw.hardwareFingerprint.trim()}`);
  return lines.join('\n');
}

export function suggestDesktopDeviceName(hw: Partial<HardwareComponentLink>, room?: string): string {
  const host = hw.hostname?.trim();
  const cpuShort = hw.cpu
    ?.trim()
    .replace(/\(R\)|\(TM\)|CPU|Processor|@.*$/gi, '')
    .replace(/\(.*\)$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 26);
  const ramShort = hw.ram?.trim().split('(')[0]?.trim();

  const specPart = [cpuShort, ramShort].filter(Boolean).join(' / ');
  if (host && specPart) return `PC ${host} (${specPart})`;
  if (host) return `Máy tính để bàn ${host}`;
  if (room && specPart) return `PC ${extractRoomCode(room)} (${specPart})`;
  if (specPart) return `Máy tính để bàn (${specPart})`;
  return room ? `Máy tính để bàn ${room}` : 'Máy tính để bàn lắp ráp';
}

/**
 * Checks whether the current hardware components already belong to an existing linked device.
 */
export function findLinkedDeviceByHardware(
  devices: Device[],
  hw: Partial<HardwareComponentLink>,
  excludeDeviceId?: string | null
): { device: Device; matchReasons: string[] } | null {
  const targetBios = isUsableBiosSerial(hw.biosSerial) ? hw.biosSerial!.trim().toLowerCase() : '';
  const targetHost = (hw.hostname || '').trim().toLowerCase();
  const targetFp = (hw.hardwareFingerprint || computeHardwareFingerprint(hw)).trim().toLowerCase();

  for (const dev of devices) {
    if (excludeDeviceId && dev.id === excludeDeviceId) continue;
    const hp = dev.hardwareProfile;
    const specsLower = (dev.specs || '').toLowerCase();
    const reasons: string[] = [];

    if (targetBios) {
      const devBios = (hp?.biosSerial || '').trim().toLowerCase();
      if ((devBios && devBios === targetBios) || specsLower.includes(targetBios)) {
        reasons.push(`Trùng Serial BIOS/Main (${hw.biosSerial?.trim()})`);
      }
    }

    if (targetFp && hp?.hardwareFingerprint && hp.hardwareFingerprint.toLowerCase() === targetFp) {
      reasons.push(`Trùng mã liên kết phần cứng (${hp.hardwareFingerprint})`);
    }

    if (reasons.length === 0 && targetHost && hp?.hostname && hp.hostname.trim().toLowerCase() === targetHost) {
      reasons.push(`Trùng tên máy (${hw.hostname?.trim()})`);
    }

    if (reasons.length > 0) {
      return { device: dev, matchReasons: reasons };
    }
  }

  return null;
}

/**
 * Parses JSON probe output, Windows `systeminfo`, `msinfo32`, `wmic`, or Vietnamese/English key-value text.
 */
export function parseHardwareInput(rawText: string): Partial<HardwareComponentLink> | null {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;

  const jsonCandidateMatch = trimmed.match(/\{[\s\S]*\}/);
  if (jsonCandidateMatch) {
    const rawJson = jsonCandidateMatch[0];
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      try {
        parsed = JSON.parse(rawJson.replace(/\r?\n/g, ' '));
      } catch {
        parsed = null;
      }
    }
    if (parsed && typeof parsed === 'object') {
      const result: Partial<HardwareComponentLink> = {
        cpu: cleanField(parsed.cpu || parsed.CPU || parsed.processor),
        ram: cleanField(parsed.ram || parsed.RAM || parsed.memory),
        mainboard: cleanField(parsed.mainboard || parsed.Mainboard || parsed.motherboard || parsed.board),
        storage: cleanField(parsed.storage || parsed.Storage || parsed.disk || parsed.disks),
        biosSerial: cleanField(parsed.biosSerial || parsed.serial || parsed.Serial || parsed.boardSerial),
        hostname: cleanField(parsed.hostname || parsed.Hostname || parsed.computerName || parsed.name),
        gpu: cleanField(parsed.gpu || parsed.GPU),
        os: cleanField(parsed.os || parsed.OS),
        collectionMethod: 'clipboard_paste',
        lastSyncedAt: new Date().toISOString()
      };
      result.hardwareFingerprint = computeHardwareFingerprint(result);
      if (hasAnyHardwareValue(result)) return result;
    }
  }

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: Partial<HardwareComponentLink> = {
    collectionMethod: 'clipboard_paste',
    lastSyncedAt: new Date().toISOString()
  };

  for (const line of lines) {
    const sepIdx = line.includes(':') ? line.indexOf(':') : line.indexOf('=');
    if (sepIdx === -1) continue;
    const key = line.slice(0, sepIdx).trim().toLowerCase();
    const val = line.slice(sepIdx + 1).trim();
    if (!val) continue;

    if (/^(cpu|processor|bộ vi xử lý|vi xử lý)/.test(key)) {
      out.cpu = out.cpu || val;
    } else if (/^ram_bytes$/.test(key)) {
      const bytes = Number(val.replace(/[^\d]/g, ''));
      if (bytes > 0 && !out.ram) {
        out.ram = `${Math.round(bytes / (1024 * 1024 * 1024))} GB RAM`;
      }
    } else if (/^(ram|total physical memory|installed physical memory|bộ nhớ)/.test(key)) {
      out.ram = out.ram || val;
    } else if (/^(mainboard|motherboard|baseboard|system model|bo mạch chủ)/.test(key)) {
      out.mainboard = out.mainboard && !out.mainboard.toLowerCase().includes(val.toLowerCase())
        ? `${out.mainboard} ${val}`.trim()
        : (out.mainboard || val);
    } else if (/^(storage|disk|ổ cứng|drive|ssd|hdd)/.test(key)) {
      out.storage = out.storage ? `${out.storage} + ${val}` : val;
    } else if (/^(bios serial|board serial|serial|serial number|số sê-ri)/.test(key)) {
      out.biosSerial = out.biosSerial || val;
    } else if (/^(host name|hostname|computer name|system name|tên máy)/.test(key)) {
      out.hostname = out.hostname || val;
    } else if (/^(os name|os|hệ điều hành)/.test(key)) {
      out.os = out.os || val;
    } else if (/^(gpu|vga|graphics|card màn hình)/.test(key)) {
      out.gpu = out.gpu || val;
    }
  }

  out.hardwareFingerprint = computeHardwareFingerprint(out);
  return hasAnyHardwareValue(out) ? out : null;
}

function cleanField(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim();
}

function hasAnyHardwareValue(hw: Partial<HardwareComponentLink>): boolean {
  return Boolean(
    hw.cpu ||
      hw.ram ||
      hw.mainboard ||
      hw.storage ||
      hw.biosSerial ||
      hw.hostname
  );
}

/**
 * Best-effort hardware read inside the browser when opened directly on the target desktop PC.
 */
export async function detectBrowserPartialHardware(): Promise<Partial<HardwareComponentLink>> {
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
  const threads = nav?.hardwareConcurrency ? `${nav.hardwareConcurrency} luồng xử lý (từ trình duyệt)` : '';
  const approxRam = nav?.deviceMemory ? `~${nav.deviceMemory} GB (ước lượng trình duyệt)` : '';

  let gpu = '';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (gl) {
      const dbg = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const renderer = (gl as WebGLRenderingContext).getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        if (typeof renderer === 'string' && renderer.trim()) {
          gpu = renderer.replace(/^ANGLE \((.*)\)$/, '$1').trim();
        }
      }
    }
  } catch {
    // Ignore WebGL unavailability
  }

  let os = '';
  try {
    if (nav?.userAgentData?.getHighEntropyValues) {
      const ua = await nav.userAgentData.getHighEntropyValues(['platform', 'platformVersion', 'architecture']);
      os = [ua.platform, ua.platformVersion, ua.architecture].filter(Boolean).join(' ');
    } else if (nav?.platform) {
      os = nav.platform;
    }
  } catch {
    os = nav?.platform || '';
  }

  return {
    cpu: threads,
    ram: approxRam,
    gpu,
    os,
    collectionMethod: 'browser_partial',
    lastSyncedAt: new Date().toISOString()
  };
}

export function generateProbeCode(): string {
  return `PC-${Math.floor(1000 + Math.random() * 9000)}`;
}

/**
 * Single-quote-only PowerShell statements (ZERO inner double quotes, ZERO % signs)
 * so cmd.exe never breaks argument parsing inside `-Command "..."`.
 * Every WMI/CIM query has try/catch, Win32 fallback, and null-safe helpers.
 */
function buildDetailedPowerShellStatements(params: {
  probeCode: string;
  serverOrigin: string;
}): string[] {
  const safeCode = params.probeCode.replace(/[^A-Za-z0-9_-]/g, '') || 'PC-AUTO';
  const cleanOrigin = params.serverOrigin.replace(/['"`$%\r\n]/g, '').replace(/\/+$/, '');
  const endpoint = `${cleanOrigin}/api/devices/hardware-probe`;

  return [
    `$ProgressPreference='SilentlyContinue'`,
    `try{[Net.ServicePointManager]::SecurityProtocol=[Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12}catch{}`,
    `function g($c){try{@(Get-CimInstance $c -EA Stop)}catch{try{@(Get-WmiObject $c -EA Stop)}catch{@()}}}`,
    `function t($v){if($null -eq $v){''}else{([string]$v).Trim()}}`,
    `$cpu=''`,
    `try{$c=g 'Win32_Processor'|Select-Object -First 1;if($c){$cn=t $c.Name;$cc=t $c.NumberOfCores;$ct=t $c.NumberOfLogicalProcessors;$cs=if($c.MaxClockSpeed -gt 0){' @ '+([string][math]::Round($c.MaxClockSpeed/1000,2))+'GHz'}else{''};$cpu=$cn+' ('+$cc+'C/'+$ct+'T'+$cs+')'}}catch{}`,
    `$ram=''`,
    `try{$rm=@{20='DDR';21='DDR2';24='DDR3';26='DDR4';27='LPDDR';28='LPDDR2';29='LPDDR3';30='LPDDR4';34='DDR5';35='LPDDR5'};$ms=g 'Win32_PhysicalMemory';if($ms.Count -gt 0){$sum=($ms|Measure-Object Capacity -Sum).Sum;$gb=[math]::Round($sum/1GB);$m1=$ms|Select-Object -First 1;$rc=[int]($m1.SMBIOSMemoryType);if($rc -eq 0 -or -not $rm.ContainsKey($rc)){$rc=[int]($m1.MemoryType)};$rt=if($rm.ContainsKey($rc)){$rm[$rc]}else{'RAM'};$rs=if($m1.ConfiguredClockSpeed){$m1.ConfiguredClockSpeed}elseif($m1.Speed){$m1.Speed}else{''};$rb=($ms|ForEach-Object{$b=t $_.Manufacturer;if($b -and $b -notmatch '^(Unknown|Undefined|0+|To Be Filled)'){$b}})|Select-Object -First 1;$st=($ms|ForEach-Object{([string][math]::Round($_.Capacity/1GB))+'GB'}) -join '+';$spd=if($rs){'-'+([string]$rs)+'MHz'}else{''};$br=if($rb){' '+$rb}else{''};$ram=([string]$gb)+' GB '+$rt+$spd+' ('+([string]$ms.Count)+' thanh: '+$st+$br+')'}else{$cs=g 'Win32_ComputerSystem'|Select-Object -First 1;if($cs -and $cs.TotalPhysicalMemory -gt 0){$ram=([string][math]::Round($cs.TotalPhysicalMemory/1GB))+' GB RAM'}}}catch{}`,
    `$mb='';$sn=''`,
    `try{$bb=g 'Win32_BaseBoard'|Select-Object -First 1;$bsn='';if($bb){$bv=t $bb.Version;$mv=if($bv -and $bv -notmatch 'Default|Filled|x\\.x|O\\.E\\.M'){' ('+$bv+')'}else{''};$mb=((t $bb.Manufacturer)+' '+(t $bb.Product)+$mv).Trim();$bsn=t $bb.SerialNumber};$bi=g 'Win32_BIOS'|Select-Object -First 1;$bis=if($bi){t $bi.SerialNumber}else{''};if($bis -and $bis -notmatch 'Default|Filled|None|O\\.E\\.M'){$sn=$bis}elseif($bsn -and $bsn -notmatch 'Default|Filled|None|O\\.E\\.M'){$sn=$bsn}else{$csp=g 'Win32_ComputerSystemProduct'|Select-Object -First 1;if($csp){$sn=t $csp.UUID}}}catch{}`,
    `$dsk=''`,
    `try{if(Get-Command Get-PhysicalDisk -EA SilentlyContinue){$pd=@(Get-PhysicalDisk -EA Stop|Where-Object{$_.BusType -ne 'USB'});if($pd.Count -gt 0){$dsk=($pd|ForEach-Object{$bt=if($_.BusType -and $_.BusType -ne 'Unknown'){[string]$_.BusType}else{''};$mt=if($_.MediaType -and $_.MediaType -ne 'Unspecified'){[string]$_.MediaType}else{''};$tp=($bt+' '+$mt).Trim();$px=if($tp){'['+$tp+'] '}else{''};$px+(t $_.FriendlyName)+' ('+([string][math]::Round($_.Size/1GB))+'GB)'}) -join ' + '}}}catch{}`,
    `if(-not $dsk){try{$dd=@(g 'Win32_DiskDrive'|Where-Object{$_.InterfaceType -ne 'USB'});if($dd.Count -eq 0){$dd=g 'Win32_DiskDrive'};$dsk=($dd|ForEach-Object{$it=t $_.InterfaceType;$px=if($it){'['+$it+'] '}else{''};$px+(t $_.Model)+' ('+([string][math]::Round($_.Size/1GB))+'GB)'}) -join ' + '}catch{}}`,
    `$os='';try{$o=g 'Win32_OperatingSystem'|Select-Object -First 1;if($o){$os=t $o.Caption}}catch{}`,
    `$gpu='';try{$vc=g 'Win32_VideoController'|Where-Object{(t $_.Name) -notmatch 'Virtual|Basic Display|Remote'}|Select-Object -First 1;if(-not $vc){$vc=g 'Win32_VideoController'|Select-Object -First 1};if($vc){$vr=if([int64]$vc.AdapterRAM -gt 0){' ('+([string][math]::Round([int64]$vc.AdapterRAM/1GB,1))+'GB)'}else{''};$gpu=(t $vc.Name)+$vr}}catch{}`,
    `$hn=if($env:COMPUTERNAME){$env:COMPUTERNAME}else{[Net.Dns]::GetHostName()}`,
    `$obj=@{probeCode='${safeCode}';hostname=$hn;cpu=$cpu;ram=$ram;mainboard=$mb;storage=$dsk;biosSerial=$sn;os=$os;gpu=$gpu}`,
    `if(Get-Command ConvertTo-Json -EA SilentlyContinue){$json=$obj|ConvertTo-Json -Compress}else{$json='hostname: '+$hn+[Environment]::NewLine+'cpu: '+$cpu+[Environment]::NewLine+'ram: '+$ram+[Environment]::NewLine+'mainboard: '+$mb+[Environment]::NewLine+'storage: '+$dsk+[Environment]::NewLine+'serial: '+$sn+[Environment]::NewLine+'os: '+$os+[Environment]::NewLine+'gpu: '+$gpu}`,
    `$clipOk=$false;try{$json|Set-Clipboard -EA Stop;$clipOk=$true}catch{};if(-not $clipOk){try{$json|clip;$clipOk=$true}catch{}}`,
    `$savedPath='';foreach($d in @($env:DUE_OUT_DIR,(Join-Path $env:USERPROFILE 'Desktop'))){if($d -and -not $savedPath){try{$f=Join-Path $d ($hn+'_cauhinh.json');[IO.File]::WriteAllText($f,$json,(New-Object Text.UTF8Encoding($false)));$savedPath=$f}catch{}}}`,
    `Write-Host '=== KET QUA CAU HINH PC ===' -ForegroundColor Green`,
    `Write-Host $json`,
    `if($savedPath){Write-Host ('-> Da luu file: '+$savedPath) -ForegroundColor Cyan}`,
    `if($clipOk){Write-Host '-> Da copy JSON vao Clipboard (Ctrl+V vao form web).' -ForegroundColor Green}`,
    `try{Invoke-RestMethod -Uri '${endpoint}' -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 5|Out-Null;Write-Host '-> Da dong bo tu dong ve he thong (${safeCode})' -ForegroundColor Cyan}catch{Write-Host '-> Hay quay lai trinh duyet va nhan Ctrl+V hoac chon file .json vua luu.' -ForegroundColor Yellow}`
  ];
}

/**
 * Generates a one-line Windows PowerShell command for PowerShell / CMD.
 */
export function buildWindowsPowerShellCommand(params: {
  probeCode: string;
  serverOrigin: string;
}): string {
  const script = buildDetailedPowerShellStatements(params).join(';');
  return `powershell -NoProfile -ExecutionPolicy Bypass -Command "${script}"`;
}

/**
 * Generates a double-clickable Windows .bat launcher (CRLF line endings, no UTF-8 BOM)
 * that collects exact PC hardware via PowerShell and automatically falls back to WMIC/systeminfo if restricted.
 */
export function buildWindowsProbeBatFile(params: {
  probeCode: string;
  serverOrigin: string;
}): string {
  const script = buildDetailedPowerShellStatements(params).join(';');
  const lines = [
    '@echo off',
    'setlocal EnableExtensions',
    'chcp 65001 >nul',
    'set "DUE_OUT_DIR=%~dp0"',
    'set "PS_EXE=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"',
    'if not exist "%PS_EXE%" set "PS_EXE=powershell"',
    'echo ============================================================',
    'echo   QUAN LY THIET BI DUE - THU THAP CAU HINH PHAN CUNG PC',
    'echo ============================================================',
    'echo Dang quet CPU, RAM (DDR3/DDR4/DDR5), Mainboard, O cung, Serial...',
    'echo.',
    `"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -Command "${script}"`,
    'if not errorlevel 1 goto :done',
    'echo.',
    'echo PowerShell khong kha dung, dang chuyen sang che do du phong (CMD/WMIC)...',
    'set "FB_FILE=%~dp0%COMPUTERNAME%_cauhinh.txt"',
    'where wmic >nul 2>&1',
    'if errorlevel 1 goto :sysinfo_fallback',
    '(',
    '  echo hostname: %COMPUTERNAME%',
    '  for /f "tokens=2 delims==" %%A in (\'wmic cpu get Name /value 2^>nul ^| findstr "="\') do echo cpu: %%A',
    '  for /f "tokens=2 delims==" %%A in (\'wmic computersystem get TotalPhysicalMemory /value 2^>nul ^| findstr "="\') do echo ram_bytes: %%A',
    '  for /f "tokens=2 delims==" %%A in (\'wmic baseboard get Manufacturer^,Product /value 2^>nul ^| findstr "="\') do echo mainboard: %%A',
    '  for /f "tokens=2 delims==" %%A in (\'wmic bios get SerialNumber /value 2^>nul ^| findstr "="\') do echo serial: %%A',
    '  for /f "tokens=2 delims==" %%A in (\'wmic diskdrive get Model^,InterfaceType /value 2^>nul ^| findstr "="\') do echo disk: %%A',
    '  for /f "tokens=2 delims==" %%A in (\'wmic os get Caption /value 2^>nul ^| findstr "="\') do echo os: %%A',
    ') > "%FB_FILE%" 2>nul',
    'goto :fallback_done',
    ':sysinfo_fallback',
    'systeminfo > "%FB_FILE%" 2>nul',
    ':fallback_done',
    'if exist "%FB_FILE%" (',
    '  type "%FB_FILE%"',
    '  type "%FB_FILE%" | clip 2>nul',
    '  echo.',
    '  echo Da copy vao Clipboard va luu file: %FB_FILE%',
    ') else (',
    '  echo Khong the thu thap tu dong. Hay chay lenh PowerShell thu cong.',
    ')',
    ':done',
    'echo.',
    'echo Nhan phim bat ky de dong cua so nay...',
    'pause >nul',
    ''
  ];
  return lines.join('\r\n');
}

/**
 * Generates a downloadable .ps1 script for IT staff to collect hardware across lab desktops.
 */
export function buildWindowsProbePs1File(params: {
  probeCode: string;
  serverOrigin: string;
}): string {
  const statements = buildDetailedPowerShellStatements(params);
  const lines = [
    '# Script Thu Thap Cau Hinh Chinh Xac May Tinh Phong May DUE',
    'if ($PSScriptRoot) { $env:DUE_OUT_DIR = $PSScriptRoot }',
    ...statements,
    'Pause',
    ''
  ];
  return lines.join('\r\n');
}

/**
 * Generates a one-line macOS / Linux Terminal command to inspect exact CPU, RAM type/speed, Mainboard, Disk type, Serial, Hostname.
 */
export function buildUnixShellCommand(params: {
  probeCode: string;
  serverOrigin: string;
}): string {
  const cleanOrigin = params.serverOrigin.replace(/\/+$/, '');
  const endpoint = `${cleanOrigin}/api/devices/hardware-probe`;
  return `python3 -c 'import json,platform,socket,subprocess,urllib.request,shutil;h=socket.gethostname();osn=platform.platform();cpu=subprocess.getoutput("sysctl -n machdep.cpu.brand_string 2>/dev/null || lscpu | grep -m1 \"Model name\" | cut -d: -f2").strip();ram=subprocess.getoutput("system_profiler SPMemoryDataType 2>/dev/null | awk -F: \"/Size:|Type:|Speed:/{gsub(/^[ \\t]+/,\\\"\\\",\\$2);s=s\\\" \\\"\\$2} END{print s}\" || (free -b | awk \"/Mem:/{printf \\\"%.0f GB\\\", \\$2/1073741824}\")").strip();sn=subprocess.getoutput("ioreg -l | awk -F\\\" \"/IOPlatformSerialNumber/{print \\$4}\" 2>/dev/null || cat /sys/class/dmi/id/product_serial 2>/dev/null").strip();mb=subprocess.getoutput("sysctl -n hw.model 2>/dev/null || (paste -d\\\" \\\" /sys/class/dmi/id/board_vendor /sys/class/dmi/id/board_name 2>/dev/null)").strip();dsk=subprocess.getoutput("diskutil info / 2>/dev/null | awk -F: \"/Disk Size|Device \\/ Media Name|Protocol:/{print \\$2}\" | tr \"\\n\" \" \" || lsblk -d -o TRAN,MODEL,SIZE -n | head -n2 | tr \"\\n\" \"+\"").strip();d={"probeCode":"${params.probeCode}","hostname":h,"cpu":cpu,"ram":ram,"mainboard":mb,"storage":dsk,"biosSerial":sn,"os":osn};j=json.dumps(d,ensure_ascii=False);print(j);cmd="pbcopy" if shutil.which("pbcopy") else ("xclip -selection clipboard" if shutil.which("xclip") else "");subprocess.run(cmd.split(),input=j.encode()) if cmd else None;req=urllib.request.Request("${endpoint}",data=j.encode(),headers={"Content-Type":"application/json"});urllib.request.urlopen(req,timeout=5)'`;
}
