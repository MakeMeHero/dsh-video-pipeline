/**
 * folder-scan.js — read-only scanner for local AI video project folders.
 *
 * Recognises the common layouts found in real projects:
 *   1) 01.剧本脚本 / 02.图片 / 03.视频 / 04.音乐 / 05.成品
 *   2) 角色资产 / 关键帧(/第N集) / 视频素材(/第N集) / 成片 / 01-剧本与脚本.md
 *   3) Free-form folders exported from 即梦 / 豆包 / 可灵 (unnumbered jimeng-*.mp4 / *.png)
 *
 * Also parses Markdown script files (metadata, 故事剧本 section, character tables and
 * storyboard tables) and reads MP4 mvhd/tkhd headers to get true duration & resolution.
 *
 * This module NEVER writes into the scanned directory.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
export const VID_EXT = new Set(['.mp4', '.mov', '.webm', '.m4v', '.mkv']);
export const AUD_EXT = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac']);
export const DOC_EXT = new Set(['.md', '.markdown', '.txt']);

const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '__macosx', '@eadir', '.idea', '.vscode', '.thumbs', 'thumbnails', '素材收件箱']);
const MAX_SCAN_FILES = 12000;
const MAX_DEPTH = 4;
const FLOW7_MODULE_DIRS = ['01.剧本', '02.角色', '03.脚本', '04.关键帧', '05.分镜', '06.声音', '07.成品'];

/** Read a markdown / text script tolerating UTF-8, BOM UTF-16, or Windows GBK (ANSI) encoding. */
function readTextSmart(file, maxBytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const st = fs.fstatSync(fd);
    const size = Math.max(0, Math.min(st.size, maxBytes));
    const buf = Buffer.alloc(size);
    if (size > 0) fs.readSync(fd, buf, 0, size, 0);
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
    if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
    if (buf.length > 4 && buf.subarray(0, 64).includes(0)) return buf.toString('utf16le');
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch { return new TextDecoder('gb18030').decode(buf); }
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

function toPosix(p) { return p.split(path.sep).join('/'); }
function normDirKey(p) { return process.platform === 'win32' ? String(p).toLowerCase() : String(p); }

export function folderIdFor(realPath) {
  return 'fl' + crypto.createHash('sha1').update(normDirKey(realPath)).digest('hex').slice(0, 12);
}

/** Resolve a user-supplied folder path and make sure it exists and is a directory. */
export function resolveExistingDir(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw Object.assign(new Error('请输入文件夹路径'), { status: 400 });
  }
  // Strip surrounding quotes users often copy from Explorer ("Copy as path").
  const cleaned = input.trim().replace(/^["']+|["']+$/g, '');
  let real;
  try { real = fs.realpathSync(path.resolve(cleaned)); }
  catch { throw Object.assign(new Error('文件夹不存在或无法访问：' + cleaned), { status: 400 }); }
  let st;
  try { st = fs.statSync(real); } catch { throw Object.assign(new Error('无法读取文件夹：' + real), { status: 400 }); }
  if (!st.isDirectory()) throw Object.assign(new Error('这不是一个文件夹：' + real), { status: 400 });
  return real;
}

/** Parse MP4 duration (mvhd) and video track size (tkhd) with tiny random-access reads. */
export function readMp4Info(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    let pos = 0;
    let moovStart = -1, moovEnd = -1;
    while (pos + 8 <= size) {
      const hdr = Buffer.alloc(16);
      if (fs.readSync(fd, hdr, 0, 16, pos) < 8) break;
      let boxSize = hdr.readUInt32BE(0);
      const type = hdr.toString('ascii', 4, 8);
      let hdrSize = 8;
      if (boxSize === 1) {
        boxSize = Number(hdr.readBigUInt64BE(8));
        hdrSize = 16;
      } else if (boxSize === 0) {
        boxSize = size - pos;
      }
      if (boxSize < hdrSize) break;
      if (type === 'moov') { moovStart = pos + hdrSize; moovEnd = pos + boxSize; break; }
      pos += boxSize;
    }
    if (moovStart < 0) return null;
    const len = Math.min(moovEnd - moovStart, 6 * 1024 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, moovStart);

    const findBox = (type, from, to) => {
      let i = from;
      while (i + 8 <= to) {
        const idx = buf.indexOf(type, i, 'ascii');
        if (idx < 0 || idx >= to) return -1;
        // Box start is idx-4 (size field); content starts at idx+4.
        const boxStart = idx - 4;
        if (boxStart >= from && boxStart + 8 <= to) {
          const bsize = buf.readUInt32BE(boxStart);
          if (bsize >= 8 && boxStart + bsize <= to + 8) return idx + 4;
        }
        i = idx + 1;
      }
      return -1;
    };

    const info = { duration: null, width: 0, height: 0 };
    const mvhdC = findBox('mvhd', 0, len);
    if (mvhdC >= 0 && mvhdC + 24 <= len) {
      const ver = buf[mvhdC];
      if (ver === 1 && mvhdC + 32 <= len) {
        const ts = buf.readUInt32BE(mvhdC + 20);
        const dur = Number(buf.readBigUInt64BE(mvhdC + 24));
        if (ts > 0 && dur > 0) info.duration = Math.round((dur / ts) * 100) / 100;
      } else if (ver === 0 && mvhdC + 20 <= len) {
        const ts = buf.readUInt32BE(mvhdC + 12);
        const dur = buf.readUInt32BE(mvhdC + 16);
        if (ts > 0 && dur > 0 && dur !== 0xffffffff) info.duration = Math.round((dur / ts) * 100) / 100;
      }
    }

    let search = 0;
    while (search < len) {
      const trakC = findBox('trak', search, len);
      if (trakC < 0) break;
      const trakBoxStart = trakC - 8;
      const trakEnd = trakBoxStart + (trakBoxStart >= 0 ? buf.readUInt32BE(trakBoxStart) : 0);
      const limit = Math.min(len, Math.max(trakC + 64, trakEnd));
      const tkhdC = findBox('tkhd', trakC, limit);
      if (tkhdC >= 0) {
        const ver = buf[tkhdC];
        const wOff = ver === 1 ? 88 : 76;
        if (tkhdC + wOff + 8 <= limit) {
          const w = buf.readUInt32BE(tkhdC + wOff) / 65536;
          const h = buf.readUInt32BE(tkhdC + wOff + 4) / 65536;
          if (w > 0 && h > 0) {
            const width = Math.round(w), height = Math.round(h);
            if (!info.width || (w !== h && info.width === info.height)) { info.width = width; info.height = height; }
            else if (!info.width) { info.width = width; info.height = height; }
          }
        }
      }
      search = trakC + 8;
    }
    return info;
  } catch {
    return null;
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* ignore */ } }
  }
}

function ratioLabel(w, h) {
  if (!w || !h) return '';
  const r = w / h;
  const known = [[16 / 9, '16:9'], [9 / 16, '9:16'], [4 / 3, '4:3'], [3 / 4, '3:4'], [1, '1:1'], [21 / 9, '21:9']];
  for (const [k, label] of known) if (Math.abs(r - k) / k < 0.06) return label;
  return w > h ? '16:9' : (w < h ? '9:16' : '1:1');
}

/** Natural string comparator (handles Chinese + embedded numbers). */
function naturalCmp(a, b) {
  return String(a).localeCompare(String(b), 'zh-CN', { numeric: true, sensitivity: 'base' });
}

function cleanMdCell(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .trim();
}

/** Extract tables from a Markdown text into { headers, rows } objects. */
function extractTables(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const tables = [];
  let i = 0;
  let lastHeading = '';
  while (i < lines.length) {
    const hd = lines[i].match(/^\s*#{1,6}\s+(.+)$/);
    if (hd) lastHeading = hd[1].trim();
    if (!/^\s*\|/.test(lines[i])) { i++; continue; }
    const raw = [];
    while (i < lines.length && /^\s*\|/.test(lines[i])) { raw.push(lines[i]); i++; }
    const splitRow = (line) => {
      let s = line.trim();
      if (s.startsWith('|')) s = s.slice(1);
      if (s.endsWith('|')) s = s.slice(0, -1);
      return s.split(/(?<!\\)\|/).map((c) => cleanMdCell(c.replace(/\\\|/g, '|')));
    };
    if (raw.length < 2) continue;
    const headers = splitRow(raw[0]);
    const bodyRows = [];
    for (let k = 1; k < raw.length; k++) {
      const cells = splitRow(raw[k]);
      if (cells.every((c) => /^[\s:-]+$/.test(c))) continue; // separator row
      bodyRows.push(cells);
    }
    if (bodyRows.length) tables.push({ headers, rows: bodyRows, heading: lastHeading });
  }
  return tables;
}

function findCol(headers, re, excludeRe) {
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i];
    if (excludeRe && excludeRe.test(h)) continue;
    if (re.test(h)) return i;
  }
  return -1;
}

function parseDurSec(text, fallback) {
  const m = String(text || '').match(/(\d+(?:\.\d+)?)\s*(?:[-–~—]\s*(\d+(?:\.\d+)?))?\s*(?:s|S|秒)?/);
  if (!m) return fallback;
  const a = Number(m[1]);
  if (m[2]) { const b = Number(m[2]); if (b > a && b <= 120) return Math.round(((a + b) / 2) * 10) / 10; }
  return a > 0 && a <= 600 ? a : fallback;
}

/** Parse shot numbering from a filename stem. Returns null when unnumbered. */
export function parseShotInfo(stem, dirRel) {
  let s = String(stem || '').trim();
  let ep = null;
  const epM = s.match(/^第\s*(\d+)\s*集\s*[-_–—\s]*/);
  if (epM) { ep = Number(epM[1]); s = s.slice(epM[0].length); }
  if (ep === null && dirRel) {
    const dm = String(dirRel).match(/(?:^|\/)(?:第\s*(\d+)\s*集|(?:EP|ep)\s*0*(\d+))(?:\/|$)/);
    if (dm) ep = Number(dm[1] || dm[2]);
  }
  if (!s || /^jimeng[-_]/i.test(s) || /^20\d{2}[-_.]\d{1,2}[-_.]\d{1,2}/.test(s) || /^\d{4,}/.test(s)) {
    return { num: null, sub: 0, ep, rest: s };
  }
  let num = null, sub = 0, rest = '';
  let m = s.match(/^(?:镜头|镜|shot|clip|片段|视频)\s*[-_#]?\s*0*(\d{1,3})(?:\s*[-_–—.]\s*0*(\d{1,2}))?(?=\s|[-_–—]|$)?\s*(.*)$/i);
  if (m) {
    num = Number(m[1]);
    sub = m[2] !== undefined ? Number(m[2]) : 0;
    rest = (m[3] || '').replace(/^[-_–—.\s]+/, '');
  } else {
    m = s.match(/^0*(\d{1,3})(?:\s*[-_–—]\s*0*(\d{1,2}))?(?:\s*[-_–—\s]|$)(.*)$/);
    if (m) {
      num = Number(m[1]);
      sub = m[2] !== undefined ? Number(m[2]) : 0;
      rest = m[3] || '';
    }
  }
  if (num === null || num <= 0 || num > 500) return { num: null, sub: 0, ep, rest: s };
  return { num, sub, ep, rest };
}

function cleanRoleBase(stem) {
  let s = String(stem || '').replace(/\.[^.]+$/, '').trim();
  if (/^jimeng[-_]/i.test(s)) return '';
  // Cut suffix descriptors like "-定妆照-蓝色版", "_三视图", "（正面）" etc.
  s = s.split(/[（(\[【]/)[0];
  const parts = s.split(/[-_]/).filter(Boolean);
  if (parts.length) {
    // Keep leading parts until we hit a descriptor word like 定妆照/蓝色版/v2
    const keep = [];
    for (const p of parts) {
      if (/^(定妆|定妆照|三视图|人设|蓝色版|红色版|v\d+|版本?\d*)$/i.test(p) || /定妆照|三视图/.test(p)) break;
      keep.push(p);
      if (keep.length >= 2) break;
    }
    s = keep.join('-') || parts[0];
  }
  s = s.replace(/定妆照|三视图|人设/g, '').trim();
  return s.slice(0, 24);
}

function isTestRel(rel) { return /(^|\/)(测试|test|tests|连通测试)(\/|$)/i.test(rel) || /连通测试|测试[:：]/i.test(rel); }

function dirHasAny(dirRel, re) {
  return dirRel.split('/').some((seg) => re.test(seg));
}

const RE_CHAR_DIR = /角色|人设|定妆|角色资产|char|role|persona/i;
const RE_KF_DIR = /关键帧|分镜图|首帧|尾帧|帧图|图片|图片素材|kf|frame|storyboard|^0?\d[._-]?图片/i;
const RE_OUT_DIR = /成片|成品|导出|终稿|final|output|outputs|export/i;
const RE_VID_DIR = /视频素材|视频片段|视频|片段|镜头|clip|video|^0?\d[._-]?视频/i;
const RE_AUD_DIR = /音乐|配音|音频|音效|bgm|audio|music|sound/i;
const RE_SKIP_SCAN = /截图|参考素材库|学习资料|笔记图片/i;

/** Walk the directory tree (bounded), returning files with metadata. */
function walkFiles(root) {
  const files = [];
  const dirs = [];
  let truncated = false;
  const visit = (abs, rel, depth) => {
    if (depth > MAX_DEPTH || truncated) return;
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => naturalCmp(a.name, b.name));
    for (const ent of entries) {
      if (truncated) break;
      if (ent.name.startsWith('.')) continue;
      const entRel = rel ? rel + '/' + ent.name : ent.name;
      const entAbs = path.join(abs, ent.name);
      if (ent.isDirectory()) {
        if (SKIP_DIRS.has(ent.name.toLowerCase()) || RE_SKIP_SCAN.test(ent.name)) continue;
        if (depth < MAX_DEPTH) dirs.push(entRel);
        visit(entAbs, entRel, depth + 1);
      } else if (ent.isFile()) {
        if (files.length >= MAX_SCAN_FILES) { truncated = true; break; }
        const ext = path.extname(ent.name).toLowerCase();
        const isMedia = IMG_EXT.has(ext) || VID_EXT.has(ext) || AUD_EXT.has(ext) || DOC_EXT.has(ext);
        if (!isMedia) continue;
        let st;
        try { st = fs.statSync(entAbs); } catch { continue; }
        files.push({
          abs: entAbs, rel: toPosix(entRel), base: ent.name,
          stem: ent.name.slice(0, ent.name.length - ext.length),
          ext, dirRel: rel ? toPosix(rel) : '', size: st.size, mtimeMs: st.mtimeMs
        });
      }
    }
  };
  visit(root, '', 0);
  return { files, dirs, truncated };
}

function makeUrlBuilder(folderId) {
  return function urlFor(rel) {
    return '/video-workbench/folder-media/' + encodeURIComponent(folderId) + '/' + rel.split('/').map(encodeURIComponent).join('/');
  };
}

/** Main entry: scan a real folder and build a workbench-compatible project object. */
export function scanProjectFolder(rootInput) {
  const realRoot = resolveExistingDir(rootInput);
  const folderId = folderIdFor(realRoot);
  const urlFor = makeUrlBuilder(folderId);
  const baseName = path.basename(realRoot) || realRoot;
  const { files, dirs, truncated } = walkFiles(realRoot);

  const images = files.filter((f) => IMG_EXT.has(f.ext));
  const videosAll = files.filter((f) => VID_EXT.has(f.ext));
  const audios = files.filter((f) => AUD_EXT.has(f.ext));
  const docs = files.filter((f) => DOC_EXT.has(f.ext));

  // ---------- Read script markdown(s) ----------
  const docScore = (f) => {
    let sc = 0;
    if (/剧本/.test(f.base)) sc += 12;
    if (/脚本/.test(f.base)) sc += 8;
    if (/script/i.test(f.base)) sc += 6;
    if (/^0?1[-_.、\s]/.test(f.base)) sc += 5;
    if (dirHasAny(f.dirRel, /剧本|脚本|文案|script/i)) sc += 4;
    if (/分镜/.test(f.base)) sc += 2;
    if (/笔记|学习|教程|readme|说明/i.test(f.base)) sc -= 12;
    sc += Math.min(3, f.size / 2000);
    return sc;
  };
  const sortedDocs = docs.slice().sort((a, b) => docScore(b) - docScore(a) || naturalCmp(a.rel, b.rel));
  const mainDoc = sortedDocs.length && docScore(sortedDocs[0]) > -8 ? sortedDocs[0] : null;
  let md = '';
  if (mainDoc) {
    try { md = readTextSmart(mainDoc.abs, 400000); } catch { md = ''; }
  }
  // Secondary character design doc (e.g. 01.剧本脚本/角色设计.md)
  let charDocText = '';
  const charDoc = sortedDocs.find((f) => f !== mainDoc && /角色|人设|设定/.test(f.base) && f.size < 200000);
  if (charDoc) { try { charDocText = readTextSmart(charDoc.abs, 200000); } catch { /* ignore */ } }

  // ---------- Parse markdown metadata, script body, tables ----------
  const headText = md.slice(0, 2000);
  let targetAspect = '';
  const aspM = headText.match(/画幅[^0-9\n]{0,6}(\d{1,2}\s*[:：]\s*\d{1,2})/) || headText.match(/(\d{1,2})\s*[:：]\s*(\d{1,2})\s*(?:竖屏|横屏|画幅)/);
  if (aspM) targetAspect = aspM[1].replace(/\s+/g, '').replace('：', ':');

  let styleTags = [];
  const styleM = headText.match(/风格\s*[：:]\s*([^\n>]+)/);
  if (styleM) styleTags = styleM[1].split(/[×✕xX·、，,｜|/]/).map((s) => s.trim()).filter((s) => s.length >= 2 && s.length <= 24 && !/画幅|时长|单集|比例|分辨率|[：:]/.test(s)).slice(0, 6);

  const tables = md ? extractTables(md) : [];
  // Storyboard tables (supports multiple episode tables and explicit sub-shot labels like 5-1 / 5-2)
  const sbRows = [];
  let scriptCols = 'su';
  let firstSbTable = null;
  for (const t of tables) {
    const h = t.headers;
    const cNum = findCol(h, /^(镜号|镜头|序号|镜次|镜号\/名称|shot)$/i);
    const cNumLoose = cNum >= 0 ? cNum : findCol(h, /镜号|序号|镜头编号/);
    const cSizeCam = findCol(h, /景别与运镜|景别.*运镜/);
    const cSize = findCol(h, /^景别$|景别/);
    const cCam = findCol(h, /运镜|镜头运动|摄影机/);
    const cDur = findCol(h, /时长|秒数|建议秒/);
    const cDesc = findCol(h, /画面内容|画面与动作|画面描述|分镜内容|动作描述|内容描述/);
    const cDescLoose = cDesc >= 0 ? cDesc : findCol(h, /画面|内容/);
    const cLine = findCol(h, /台词|对白|口播/);
    const cSound = findCol(h, /声音设计|音乐与音效|音效|配乐|音乐/);
    const cTrans = findCol(h, /转场/);
    if (cNumLoose < 0 && cDescLoose < 0) continue;
    if (!(cNumLoose >= 0 || cSize >= 0 || cSizeCam >= 0 || cCam >= 0)) continue;
    if (t.heading && /角色|阵营|人设|目录规范|进度|素材目录/.test(t.heading) && cNumLoose < 0) continue;
    if (t.rows.length < 1) continue;
    const isXmas = cSizeCam >= 0 || (cSize >= 0 && h.length <= 5 && !cCam);
    if (!firstSbTable) firstSbTable = isXmas;
    const thEpM = (t.heading || '').match(/第\s*(\d+)\s*集/);
    const tableEp = thEpM ? Number(thEpM[1]) : null;
    let added = 0;
    t.rows.forEach((r, idx) => {
      let lblRaw = cNumLoose >= 0 ? String(r[cNumLoose] || '').trim() : String(idx + 1);
      let ep = tableEp;
      const epPre = lblRaw.match(/^第\s*(\d+)\s*集\s*[-_–—\s]*/);
      if (epPre) { ep = Number(epPre[1]); lblRaw = lblRaw.slice(epPre[0].length); }
      const mNumSub = lblRaw.match(/^(?:镜头|镜|shot)?\s*0*(\d+)(?:\s*[-_.]\s*0*(\d+))?/i);
      const num = mNumSub ? Number(mNumSub[1]) : (idx + 1);
      const sub = mNumSub && mNumSub[2] !== undefined ? Number(mNumSub[2]) : 0;
      const desc = (cDescLoose >= 0 ? r[cDescLoose] : '') || '';
      if (!desc && !mNumSub) return;
      let size = cSize >= 0 ? r[cSize] : '';
      let cam = cCam >= 0 ? r[cCam] : '';
      if (cSizeCam >= 0) {
        const combined = r[cSizeCam] || '';
        const parts = combined.split(/[，,；;：:]/).map((s) => s.trim()).filter(Boolean);
        size = parts[0] || combined.slice(0, 10);
        cam = parts.slice(1).join('，') || '';
      }
      let line = cLine >= 0 ? (r[cLine] || '').trim() : '';
      if (!line || line === '—' || line === '-' || line === '无') line = '无对白';
      const origLabel = sub > 0 ? (num + '-' + sub) : String(num);
      sbRows.push({
        num, sub, ep, origLabel,
        size: size || '中景', cam: cam || '固定', dur: parseDurSec(cDur >= 0 ? r[cDur] : '', 5),
        desc: desc || ('镜头 ' + origLabel + '（详见原脚本表）'),
        line,
        sound: (cSound >= 0 && r[cSound]) ? r[cSound] : '（脚本未填写音效）',
        transition: cTrans >= 0 && r[cTrans] ? r[cTrans] : '硬切'
      });
      added++;
    });
    if (added) { scriptCols = isXmas ? 'xmas' : 'su'; }
  }

  // Character table (prefer 代号/角色 col over 原型 col)
  const charMeta = [];
  for (const text of [md, charDocText]) {
    if (!text) continue;
    for (const t of extractTables(text)) {
      const cName = findCol(t.headers, /^代号$|^角色$|^角色名$|^名称$/, /原型/) >= 0
        ? findCol(t.headers, /^代号$|^角色$|^角色名$|^名称$/, /原型/)
        : findCol(t.headers, /角色|代号|名称/, /原型/);
      const cLook = findCol(t.headers, /外貌|外观|形象关键词|外观特征|外观关键词/);
      if (cName < 0 || cLook < 0 || t.rows.length < 1 || t.rows.length > 30) continue;
      const cPersona = findCol(t.headers, /人设|性格|定位|职能|特点/);
      const cCamp = findCol(t.headers, /阵营/);
      for (const r of t.rows) {
        const name = cleanRoleBase(r[cName]) || (r[cName] || '').trim();
        if (!name || name.length > 20) continue;
        const look = r[cLook] || '';
        const persona = cPersona >= 0 ? r[cPersona] : '';
        const tags = look.split(/[，,、；;]/).map((s) => s.trim()).filter((s) => s.length >= 2).slice(0, 6);
        charMeta.push({ name, look, persona, tags: tags.length ? tags : [look.slice(0, 12) || name], camp: cCamp >= 0 ? r[cCamp] : '' });
      }
      if (charMeta.length) break;
    }
    if (charMeta.length) break;
  }

  // Story script body: extract 故事剧本 / 剧本正文 section
  function extractScriptBody(text) {
    if (!text) return '';
    const cleanLines = (block) => block
      .split('\n')
      .filter((l) => !/^\s*\|/.test(l) && !/^\s*```/.test(l) && !/^\s*---+\s*$/.test(l) && !/^\s*```/.test(l))
      .map((l) => l.replace(/^>\s*/, '').replace(/\*\*/g, '').replace(/^#+\s*/, '').trim())
      .filter((l) => l && !/^\*?\*?(流水线分工|题材|类型|风格|画幅|单集时长|定妆照规范)\*?\*?\s*[：:]/.test(l))
      .join('\n\n');
    const headingRe = /^(#{1,3})\s*(.+)$/gm;
    const heads = [];
    let hm;
    while ((hm = headingRe.exec(text))) heads.push({ level: hm[1].length, title: hm[2], start: hm.index, end: headingRe.lastIndex });
    for (let i = 0; i < heads.length; i++) {
      const hd = heads[i];
      if (!/(故事剧本|剧本正文|故事梗概|剧情正文|完整剧本|故事大纲)/.test(hd.title)) continue;
      if (/分镜|设定|目录/.test(hd.title)) continue;
      let end = text.length;
      for (let j = i + 1; j < heads.length; j++) {
        if (heads[j].level <= hd.level) { end = heads[j].start; break; }
      }
      const body = cleanLines(text.slice(hd.end, end)).replace(/\n{3,}/g, '\n\n').trim();
      if (body.length >= 40) return body.slice(0, 10000);
    }
    // Fallback: longest non-table paragraphs
    const blocks = text.split(/\n\s*\n/).map((b) => cleanLines(b)).filter((b) => b.length >= 60 && !/^[-\d\s*]/.test(b.slice(0, 2)));
    blocks.sort((a, b) => b.length - a.length);
    if (blocks[0]) return blocks[0].slice(0, 6000);
    return cleanLines(text).slice(0, 4000).trim();
  }
  const scriptText = extractScriptBody(md) || (mainDoc ? '' : '（本文件夹没有找到剧本 .md 文件；可以直接在这里编写故事剧本，或补充分镜表。）');

  // ---------- Classify images into role images vs keyframes ----------
  const roleImgs = [];
  const kfImgs = [];
  for (const f of images) {
    const inCharDir = dirHasAny(f.dirRel, RE_CHAR_DIR);
    const inOutDir = dirHasAny(f.dirRel, RE_OUT_DIR);
    const info = parseShotInfo(f.stem, f.dirRel);
    f._shot = info;
    const nameRole = /角色|定妆|人设/.test(f.stem);
    const nameShot = /镜头|首帧|尾帧|关键帧/.test(f.stem) || info.num !== null;
    const isRole = !inOutDir && !isTestRel(f.rel) && (inCharDir || (nameRole && !nameShot));
    if (isRole) roleImgs.push(f);
    else if (!inOutDir && !isTestRel(f.rel)) {
      kfImgs.push(f);
    }
  }

  // Build character list — only characters with real images, enriched by markdown table
  const usedRoleFiles = new Set();
  const chars = [];
  const usedIds = new Set();
  const pushChar = (name, file, meta, idx) => {
    let id = name || ('role' + (idx + 1));
    const baseId = id;
    let dupN = 2;
    while (usedIds.has(id)) id = baseId + '-' + (dupN++);
    usedIds.add(id);
    let tags = meta && meta.tags && meta.tags.length ? meta.tags.slice() : [];
    if (!tags.length) {
      tags = fTagsFromStem(file.stem, name);
    }
    const lookNote = meta && meta.look ? meta.look : '';
    const title = (meta && meta.persona ? meta.persona : '').slice(0, 22) || tags.slice(0, 2).join(' · ') || '角色定妆资产';
    chars.push({
      id, name: name || ('角色 ' + (idx + 1)),
      title,
      img: urlFor(file.rel),
      tags: tags.length ? tags : ['角色定妆照'],
      voice: '见分镜表台词列（如有配音以项目音频文件为准）',
      role: lookNote ? lookNote.slice(0, 80) : title,
      appearance: lookNote || undefined,
      threeView: /三视图/.test(file.base),
      srcName: file.rel
    });
    usedRoleFiles.add(file.rel);
  };
  function fTagsFromStem(stem, name) {
    const rest = stem.replace(name || '', '').replace(/^[-_]+|[-_]+$/g, '');
    const parts = rest.split(/[-_、，,\s]+/).map((s) => s.trim()).filter((s) => s && !/定妆照|三视图|人设/.test(s) && s.length <= 16);
    return parts.slice(0, 4);
  }
  // First match markdown character names to role image files
  charMeta.forEach((meta) => {
    const m = roleImgs.find((f) => {
      if (usedRoleFiles.has(f.rel)) return false;
      const cb = cleanRoleBase(f.stem);
      return cb === meta.name || f.stem.indexOf(meta.name) >= 0 || (cb && meta.name.indexOf(cb) === 0);
    });
    if (m) pushChar(meta.name, m, meta, chars.length);
  });
  // Then remaining role image files (up to 24)
  for (const f of roleImgs) {
    if (chars.length >= 24) break;
    if (usedRoleFiles.has(f.rel)) continue;
    const nm = cleanRoleBase(f.stem) || ('角色' + (chars.length + 1));
    const meta = charMeta.find((cm) => cm.name === nm || nm.indexOf(cm.name) >= 0);
    pushChar(nm, f, meta || null, chars.length);
  }

  // ---------- Classify videos into project clips vs exported 成片 ----------
  const outVideos = videosAll.filter((f) => dirHasAny(f.dirRel, RE_OUT_DIR) && !isTestRel(f.rel));
  const clipVideosAll = videosAll.filter((f) => !dirHasAny(f.dirRel, RE_OUT_DIR));
  const testVideos = clipVideosAll.filter((f) => isTestRel(f.rel));
  const clipVideos = clipVideosAll.filter((f) => !isTestRel(f.rel));

  // MP4 header probing is lazy (at most 1 probe per shot, cached by path)
  const probeCache = new Map();
  const probe = (f) => {
    if (probeCache.has(f.rel)) return probeCache.get(f.rel);
    const info = f && f.ext === '.mp4' ? readMp4Info(f.abs) : null;
    probeCache.set(f.rel, info || null);
    return info || null;
  };

  for (const f of clipVideos) f._shot = parseShotInfo(f.stem, f.dirRel);

  // Detect multi-episode layout (distinct 第N集 / EPn numbers across dirs or filenames).
  // Single-episode folders keep plain labels ("1", "2", ...) so storyboards join cleanly.
  const epSet = new Set();
  for (const f of kfImgs) if (f._shot && f._shot.ep) epSet.add(f._shot.ep);
  for (const f of clipVideos) if (f._shot && f._shot.ep) epSet.add(f._shot.ep);
  for (const r of sbRows) if (r.ep) epSet.add(r.ep);
  const multiEp = epSet.size > 1;
  const epPartOf = (ep) => (multiEp ? (ep || 0) : 0);
  const gkFor = (num, ep) => epPartOf(ep) + ':' + num;
  const gkParts = (gk) => { const i = gk.indexOf(':'); return [Number(gk.slice(0, i)), Number(gk.slice(i + 1))]; };

  // Group numbered keyframes & videos by group key (epKey:num) — media sub numbers stay on the same shot
  const kfByGroup = new Map();
  const vidByGroup = new Map();
  const unnumberedKf = [];
  const unnumberedVid = [];
  for (const f of kfImgs) {
    const num = f._shot ? f._shot.num : null;
    if (num === null) { unnumberedKf.push(f); continue; }
    const gk = gkFor(num, f._shot.ep);
    if (!kfByGroup.has(gk)) kfByGroup.set(gk, []);
    kfByGroup.get(gk).push(f);
  }
  for (const f of clipVideos) {
    const num = f._shot ? f._shot.num : null;
    if (num === null) { unnumberedVid.push(f); continue; }
    const gk = gkFor(num, f._shot.ep);
    if (!vidByGroup.has(gk)) vidByGroup.set(gk, []);
    vidByGroup.get(gk).push(f);
  }
  for (const list of kfByGroup.values()) list.sort((a, b) => ((a._shot.sub || 0) - (b._shot.sub || 0)) || naturalCmp(a.base, b.base));
  for (const list of vidByGroup.values()) list.sort((a, b) => ((a._shot.sub || 0) - (b._shot.sub || 0)) || naturalCmp(a.base, b.base));

  // Storyboard rows by group key (preserves sub-shot rows 5-1 / 5-2 as separate rows in one group)
  const sbByGroup = new Map();
  for (const r of sbRows) {
    const gk = gkFor(r.num, r.ep);
    if (!sbByGroup.has(gk)) sbByGroup.set(gk, []);
    sbByGroup.get(gk).push(r);
  }

  const gkSet = new Set();
  sbRows.forEach((r) => gkSet.add(gkFor(r.num, r.ep)));
  kfByGroup.forEach((_, k) => gkSet.add(k));
  vidByGroup.forEach((_, k) => gkSet.add(k));
  let gks = Array.from(gkSet).sort((a, b) => { const pa = gkParts(a), pb = gkParts(b); return (pa[0] - pb[0]) || (pa[1] - pb[1]); });

  // No numbered groups at all (pure unnumbered export folder): synthesize groups for unnumbered media
  if (!gks.length && (unnumberedVid.length || unnumberedKf.length)) {
    unnumberedVid.sort((a, b) => (a.mtimeMs - b.mtimeMs) || naturalCmp(a.base, b.base));
    unnumberedKf.sort((a, b) => (a.mtimeMs - b.mtimeMs) || naturalCmp(a.base, b.base));
    const count = Math.max(unnumberedVid.length, unnumberedKf.length);
    for (let i = 0; i < count; i++) {
      const gk = gkFor(i + 1, 0);
      if (i < unnumberedVid.length) vidByGroup.set(gk, [unnumberedVid[i]]);
      if (i < unnumberedKf.length) kfByGroup.set(gk, [unnumberedKf[i]]);
      gks.push(gk);
    }
    unnumberedVid.length = 0;
    unnumberedKf.length = 0;
  }

  // Assign unnumbered clips / stills to groups that lack them (no hard storyboard-table requirement)
  unnumberedVid.sort((a, b) => (a.mtimeMs - b.mtimeMs) || naturalCmp(a.base, b.base));
  const extraAssignments = new Map();
  const stillUnassignedVids = [];
  for (const v of unnumberedVid) {
    let target = null;
    if (multiEp && v._shot.ep) target = gks.find((gk) => gkParts(gk)[0] === v._shot.ep && !vidByGroup.has(gk) && !extraAssignments.has(gk)) || null;
    if (target === null) target = gks.find((gk) => !vidByGroup.has(gk) && !extraAssignments.has(gk)) || null;
    if (target !== null) {
      if (!extraAssignments.has(target)) extraAssignments.set(target, []);
      extraAssignments.get(target).push(v);
    } else stillUnassignedVids.push(v);
  }
  const extraKfAssign = new Map();
  const leftoverKfs = [];
  unnumberedKf.sort((a, b) => (a.mtimeMs - b.mtimeMs) || naturalCmp(a.base, b.base));
  for (const im of unnumberedKf) {
    let target = null;
    if (multiEp && im._shot.ep) target = gks.find((gk) => gkParts(gk)[0] === im._shot.ep && !(kfByGroup.get(gk) || []).length && !extraKfAssign.has(gk)) || null;
    if (target === null) target = gks.find((gk) => !(kfByGroup.get(gk) || []).length && !extraKfAssign.has(gk)) || null;
    if (target !== null) {
      if (!extraKfAssign.has(target)) extraKfAssign.set(target, []);
      extraKfAssign.get(target).push(im);
    } else leftoverKfs.push(im);
  }

  const usedAbs = new Set();
  const pickUnseen = (list, subWanted, fallbackAll) => {
    const out = [];
    for (const item of list) {
      if (usedAbs.has(item.abs)) continue;
      const sub = item._shot && item._shot.sub ? item._shot.sub : 0;
      if (sub === subWanted) { out.push(item); usedAbs.add(item.abs); }
    }
    if (!out.length && fallbackAll) {
      for (const item of list) {
        if (usedAbs.has(item.abs)) continue;
        out.push(item); usedAbs.add(item.abs);
        if (out.length >= 2) break;
      }
    }
    return out;
  };

  const usedLabels = new Set();
  function uniqueLabel(base) {
    const cleanBase = String(base || '1').replace(/[^0-9A-Za-z-]/g, '') || '1';
    let label = cleanBase, n = 2;
    while (usedLabels.has(label)) label = cleanBase + '-' + (n++);
    usedLabels.add(label);
    return label;
  }

  function buildShotFromParts(num, labelBase, row, kfList, vidList) {
    const videos = (vidList || []).slice();
    const kfs = (kfList || []).slice();
    let poster = '', kfFirst = '', kfLast = '';
    if (kfs.length) {
      const explicitFirst = kfs.find((k) => /首帧|起始帧/.test(k.stem));
      const explicitLast = kfs.find((k) => /尾帧|末帧/.test(k.stem));
      kfFirst = (explicitFirst || kfs[0]).rel;
      if (explicitLast && explicitLast !== (explicitFirst || kfs[0])) kfLast = explicitLast.rel;
      else if (kfs.length > 1 && kfs[kfs.length - 1] !== (explicitFirst || kfs[0]) && ((kfs[kfs.length - 1]._shot && kfs[kfs.length - 1]._shot.sub > 0) || !explicitFirst)) kfLast = kfs[kfs.length - 1].rel;
      poster = kfFirst;
    }

    const v0 = videos[0] || null;
    const v0info = v0 ? probe(v0) : null;
    const actualDur = v0info ? v0info.duration || null : null;
    const res = v0info && v0info.width ? (v0info.width + '×' + v0info.height) : '—';
    const status = videos.length ? 'review' : 'missing';
    const planDur = row ? row.dur : (actualDur ? Math.round(actualDur) || 5 : 5);
    const mode = (kfFirst && kfLast) ? 'fl' : 'first';
    const firstMedia = v0 || kfs[0] || null;

    return {
      label: uniqueLabel(labelBase),
      num,
      dur: planDur,
      shotSize: row ? row.size : '（未填写）',
      camera: row ? row.cam : '（未填写）',
      mode,
      roles: [],
      status,
      versions: videos.length || 1,
      credits: 0,
      actualDur,
      res,
      transition: row ? row.transition : '硬切',
      desc: row ? row.desc : (firstMedia ? ((firstMedia._shot && firstMedia._shot.rest) || firstMedia.stem) : '本地素材镜头'),
      line: row ? row.line : '无对白记录',
      sound: row ? row.sound : '未标注音效',
      poster: poster ? urlFor(poster) : '',
      kfFirst: kfFirst ? urlFor(kfFirst) : '',
      kfLast: kfLast ? urlFor(kfLast) : '',
      video: v0 ? urlFor(v0.rel) : '',
      videoPath: v0 ? v0.rel : '',
      extraKfs: kfs.slice(0, 8).map((k) => ({ img: urlFor(k.rel), label: k.base })),
      extraVideos: videos.slice(1, 6).map((v) => ({ src: urlFor(v.rel), label: v.base }))
    };
  }

  const shots = [];
  for (const gk of gks) {
    const [epPart, num] = gkParts(gk);
    const rows = sbByGroup.get(gk) || [];
    const kfAll = (kfByGroup.get(gk) || []).concat(extraKfAssign.get(gk) || []);
    const vidAll = (vidByGroup.get(gk) || []).concat(extraAssignments.get(gk) || []);
    const defaultBase = multiEp && epPart ? (epPart + '-' + num) : String(num);

    if (rows.length <= 1) {
      const row = rows[0] || null;
      shots.push(buildShotFromParts(num, row ? row.origLabel : defaultBase, row, kfAll, vidAll));
    } else {
      rows.forEach((row, ri) => {
        const subW = row.sub || 0;
        const subKfs = kfAll.filter((it) => !usedAbs.has(it.abs) && ((it._shot && it._shot.sub) || 0) === subW);
        const subVids = vidAll.filter((it) => !usedAbs.has(it.abs) && ((it._shot && it._shot.sub) || 0) === subW);
        const chosenKfs = subKfs.length || ri > 0 ? (subKfs.length ? subKfs.slice(0, 8) : []) : pickUnseen(kfAll, subW, true);
        const chosenVids = subVids.length || ri > 0 ? subVids : pickUnseen(vidAll, subW, true);
        chosenKfs.forEach((it) => usedAbs.add(it.abs));
        chosenVids.forEach((it) => usedAbs.add(it.abs));
        shots.push(buildShotFromParts(num, row.origLabel || defaultBase, row, chosenKfs, chosenVids));
      });
    }
  }

  // Leftover unnumbered media that didn't fill any existing group become trailing shots
  let nextExtraNum = 1;
  for (const s of shots) nextExtraNum = Math.max(nextExtraNum, (s.num || 0) + 1);
  const remKfs = leftoverKfs.slice();
  const orphans = [];
  for (const v of stillUnassignedVids) {
    const kIdx = remKfs.findIndex((im) => im.dirRel === v.dirRel);
    const kfs = kIdx >= 0 ? [remKfs.splice(kIdx, 1)[0]] : [];
    orphans.push({ num: nextExtraNum++, ep: v._shot ? v._shot.ep : null, videos: [v], kfs });
  }
  for (const im of remKfs) orphans.push({ num: nextExtraNum++, ep: im._shot ? im._shot.ep : null, videos: [], kfs: [im] });
  for (const o of orphans) {
    const base = multiEp && o.ep ? (o.ep + '-' + o.num) : String(o.num);
    shots.push(buildShotFromParts(o.num, base, null, o.kfs, o.videos));
  }

  // Folders that already have a script or character portraits, but no numbered media or
  // storyboard table yet, still open cleanly with one editable starter slot.
  if (!shots.length && (chars.length > 0 || mainDoc)) {
    shots.push({
      label: '1', num: 1, dur: 5, shotSize: '待填写', camera: '待填写', mode: 'first',
      roles: chars.slice(0, 2).map((c) => c.id), status: 'missing', versions: 1, credits: 0,
      actualDur: null, res: '—', transition: '硬切',
      desc: '已读取剧本与角色素材；文件夹中暂未识别到带镜号的镜头素材，可在「剧本与分镜」中补充镜头与提示词。',
      line: '未标注台词', sound: '未标注音效', poster: '', kfFirst: '', kfLast: '', video: '', videoPath: '',
      extraKfs: [], extraVideos: []
    });
  }

  // Match role chips by character names mentioned in the shot description
  shots.forEach((s) => {
    const descText = s.desc || '';
    const found = [];
    chars.forEach((c) => {
      const shortName = c.name.replace(/^角色/, '');
      if ((c.name && descText.indexOf(c.name) >= 0) || (shortName.length >= 2 && descText.indexOf(shortName) >= 0)) found.push(c.id);
    });
    s.roles = found.slice(0, 4);
  });

  // ---------- Outputs (成片/成品) & audio & aspect ----------
  const outputs = outVideos.slice(0, 20).map((f) => {
    const mp4 = f.ext === '.mp4' ? readMp4Info(f.abs) : null;
    return {
      name: f.base,
      note: f.rel + (mp4 && mp4.duration ? ' · ' + mp4.duration.toFixed(2) + 's' : '') + '（本地原片，只读播放）',
      video: urlFor(f.rel),
      rel: f.rel
    };
  });

  const aspectVotes = {};
  shots.forEach((s) => { if (s.res && s.res !== '—') { const [w, h] = s.res.split('×').map(Number); const r = ratioLabel(w, h); if (r) aspectVotes[r] = (aspectVotes[r] || 0) + 1; } });
  const measuredAspect = Object.keys(aspectVotes).sort((a, b) => aspectVotes[b] - aspectVotes[a])[0] || '';
  if (!targetAspect) targetAspect = measuredAspect || '16:9';
  const actualAspect = measuredAspect || targetAspect;
  const aspectWarn = !!(measuredAspect && measuredAspect !== targetAspect);

  if (!styleTags.length) {
    const m2 = md.slice(0, 2000).match(/类型\s*[：:]\s*([^\n>]+)/);
    if (m2) styleTags = m2[1].split(/[·、，,｜|/]/).map((s) => s.trim()).filter((s) => s.length >= 2 && s.length <= 20).slice(0, 4);
  }
  if (!styleTags.length) styleTags = ['本地项目素材', '画幅 ' + targetAspect];

  const styleMismatchText = aspectWarn
    ? '脚本设定画幅为 ' + targetAspect + '，但文件夹里实测视频主要为 ' + actualAspect + '（' + aspectVotes[measuredAspect] + ' 镜）。合成前请确认是否需要统一画幅或留边。'
    : (measuredAspect ? '脚本画幅 ' + targetAspect + ' 与实测视频主画幅 ' + actualAspect + ' 一致（共核对 ' + Object.values(aspectVotes).reduce((a, b) => a + b, 0) + ' 个可读 MP4）。' : '部分素材为未解析出分辨率的格式（如 webm/mov），画幅以视频实际画面为准。');

  const soundList = sbRows.map((r) => r.sound).filter((s) => s && s.indexOf('未') !== 0 && s !== '（脚本未填写音效）');
  const uniqSounds = Array.from(new Set(soundList)).slice(0, 5);
  const musicBrief = (headText.match(/配乐[^\n>：:]*[：:]\s*([^\n>]+)/) || [])[1]
    || (uniqSounds.length ? uniqSounds.join(' → ') : '脚本未单独写明 BGM 方向，可参照各镜音效描述与配音文件。');
  const noDialogue = /无对白|无人声|全片无口播/.test(scriptText + headText);
  const lineCount = shots.filter((s) => s.line && s.line.indexOf('无') !== 0 && s.line !== '未标注台词').length;
  const soundLock = noDialogue ? '脚本标注全片无对白/无人声（以原剧本设定为准）。' : '共 ' + lineCount + ' / ' + shots.length + ' 镜在分镜表中有台词记录；口播配音与音效以对齐实测时长为准。';
  const audioStatusText = audios.length
    ? '在文件夹中找到 ' + audios.length + ' 个音频文件（如 ' + audios.slice(0, 3).map((a) => a.rel).join('、') + (audios.length > 3 ? ' 等' : '') + '）'
    : '未在文件夹中找到音频文件（.mp3 / .wav / .m4a 等）';

  // ---------- Project naming, layout tag, sceneAsset ----------
  const h1M = md.match(/^#\s*《([^》]+)》(?:\s*第\s*(\d+)\s*集[^\n]*)?/m);
  let name = baseName;
  if (h1M) {
    name = h1M[2] ? (h1M[1] + '（第 ' + h1M[2] + ' 集）') : h1M[1];
  } else {
    const mDir = baseName.match(/^(.*)（第\s*(\d+)\s*集）/);
    if (mDir) name = mDir[1] + '（第 ' + mDir[2] + ' 集）';
  }
  // If a parent dir name adds context (e.g. 算力之巅 inside 初体验), keep clean folder name unless h1 gave episode info.
  const bucketPri = (d) => {
    if (/测试|^test/i.test(d)) return 99;
    if (/剧本|脚本/.test(d)) return 1;
    if (/角色|人设|02/.test(d)) return 2;
    if (/关键帧|图片|03/.test(d) && /图片|关键帧/.test(d)) return 3;
    if (/视频|03/.test(d)) return 4;
    if (/音乐|04/.test(d)) return 5;
    if (/成片|成品|05/.test(d)) return 6;
    return 20;
  };
  const topDirs = dirs.filter((d) => d.indexOf('/') === -1 && !/测试|^test/i.test(d)).sort((a, b) => (bucketPri(a) - bucketPri(b)) || naturalCmp(a, b)).slice(0, 6);
  const flow7Structured = FLOW7_MODULE_DIRS.every((d) => dirs.includes(d));
  const layoutTag = flow7Structured ? '01–07 七目录结构' : (topDirs.length ? (topDirs.slice(0, 3).join(' / ') + (topDirs.length > 3 ? ' 等' : '')) : '单目录本地素材');
  const folderHint = flow7Structured ? '01.剧本 / 02.角色 / 03.脚本 / 04.关键帧 / 05.分镜 / 06.声音 / 07.成品' : (topDirs.length ? topDirs.join(' / ') + '（本地只读扫描，不强制目录结构）' : '文件夹根目录直接存放素材（本地只读扫描）');

  // sceneAsset: prefer image with 场景/环境/空镜 in name, else shot 1 keyframe, else first keyframe
  const sceneFile = kfImgs.find((f) => /场景|环境|空镜/.test(f.stem)) || kfImgs[0] || roleImgs[0] || null;
  const sceneRelPath = sceneFile ? sceneFile.rel : '';
  const scriptRel = mainDoc ? mainDoc.rel : '';
  const project = {
    id: 'local-' + folderId.slice(2),
    folderId,
    external: true,
    name: name || baseName,
    dir: realRoot,
    flow7Structured,
    layoutTag,
    folderHint,
    scriptFile: scriptRel || '（未找到 .md 剧本文件）',
    targetAspect,
    actualAspect,
    aspectWarn,
    styleTags,
    styleTextMismatch: styleMismatchText,
    musicBrief,
    soundLock,
    audioStatusText,
    outputs,
    chars,
    sceneAsset: {
      name: sceneRelPath ? '场景 / 画面参考 · ' + (kfImgs.find((f) => f.rel === sceneRelPath) || { base: sceneRelPath }).base.replace(/\.[^.]+$/, '') : '场景参考（本文件夹暂无图片）',
      desc: sceneRelPath ? '来自 ' + sceneRelPath + '（项目文件夹真实图片）' : '在项目文件夹中放入场景图或关键帧后会自动展示在这里。',
      img: sceneRelPath ? urlFor(sceneRelPath) : ''
    },
    scriptText: (flow7Structured && !mainDoc) ? '' : (scriptText || '（未在剧本文件中解析出故事正文，可在下方直接编辑。）'),
    shots,
    scriptCols,
    scannedAt: new Date().toISOString(),
    stats: {
      videos: clipVideos.length,
      outputs: outVideos.length,
      images: images.length,
      roleImages: roleImgs.length,
      kfImages: kfImgs.length,
      audios: audios.length,
      docs: docs.length,
      shots: shots.length,
      chars: chars.length,
      storyboardRows: sbRows.length,
      testVideos: testVideos.length,
      truncated: !!truncated
    }
  };
  return project;
}

/** Lightweight candidate folder discovery under given root paths (depth ≤ 2). */
export function discoverCandidateFolders(rootInputs) {
  const out = [];
  const seen = new Set();
  const roots = (rootInputs || []).slice(0, 12);
  for (const r of roots) {
    let real;
    try { real = resolveExistingDir(r); } catch { continue; }
    const candidates = [];
    // Root itself might be a project folder
    candidates.push(real);
    try {
      const l1 = fs.readdirSync(real, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name.toLowerCase()));
      l1.sort((a, b) => naturalCmp(a.name, b.name));
      for (const d1 of l1.slice(0, 40)) {
        const p1 = path.join(real, d1.name);
        candidates.push(p1);
        // Peek one level deeper only when d1 looks like a container (few media files at its top level)
        try {
          const sub = fs.readdirSync(p1, { withFileTypes: true });
          const subFiles = sub.filter((e) => e.isFile()).length;
          if (subFiles < 3) {
            const l2 = sub.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name.toLowerCase()));
            l2.sort((a, b) => naturalCmp(a.name, b.name));
            for (const d2 of l2.slice(0, 20)) candidates.push(path.join(p1, d2.name));
          }
        } catch { /* ignore */ }
      }
    } catch { /* ignore */ }

    for (const dir of candidates.slice(0, 90)) {
      const key = normDirKey(dir);
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const base = path.basename(dir);
        // Never suggest a leaf asset bucket itself (e.g. "03.视频", "关键帧", "角色资产")
        if (dirHasAny(base, RE_CHAR_DIR) || dirHasAny(base, RE_KF_DIR) || dirHasAny(base, RE_VID_DIR) || dirHasAny(base, RE_OUT_DIR) || dirHasAny(base, RE_AUD_DIR)) continue;
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        const subDirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name);
        let ownVideos = 0, ownImages = 0, ownDocs = 0, videos = 0, images = 0, docs = 0;
        const countFiles = (arr, isOwn) => {
          for (const e of arr) {
            if (!e.isFile()) continue;
            const ext = path.extname(e.name).toLowerCase();
            if (VID_EXT.has(ext)) { videos++; if (isOwn) ownVideos++; }
            else if (IMG_EXT.has(ext)) { images++; if (isOwn) ownImages++; }
            else if (DOC_EXT.has(ext)) { docs++; if (isOwn) ownDocs++; }
          }
        };
        countFiles(entries, true);
        const strictBucketRe = /^(0?\d[._、\-]\s*)?(剧本|剧本脚本|脚本|文案|角色资产|角色|人设|关键帧|分镜|图片|图片素材|视频素材|视频片段|视频|成片|成品|音乐|配乐|音频|素材)$/;
        const mediaDirs = subDirs.filter((s) => strictBucketRe.test(s));
        for (const sd of mediaDirs.slice(0, 12)) {
          try {
            const sub = fs.readdirSync(path.join(dir, sd), { withFileTypes: true });
            countFiles(sub, false);
            for (const e of sub.filter((x) => x.isDirectory()).slice(0, 6)) {
              try { countFiles(fs.readdirSync(path.join(dir, sd, e.name), { withFileTypes: true }), false); } catch { /* ignore */ }
            }
          } catch { /* ignore */ }
        }
        // Also count batches of exported clips (e.g. jimeng-YYYY-MM-DD-* subfolders, each holding a clip + cover)
        const exportDirs = subDirs.filter((s) => /^(jimeng[-_]|dreamina[-_])/i.test(s));
        let expVids = 0, expImgs = 0;
        for (const ed of exportDirs.slice(0, 40)) {
          try {
            for (const f of fs.readdirSync(path.join(dir, ed), { withFileTypes: true })) {
              if (!f.isFile()) continue;
              const ext = path.extname(f.name).toLowerCase();
              if (VID_EXT.has(ext)) expVids++;
              else if (IMG_EXT.has(ext)) expImgs++;
            }
          } catch { /* ignore */ }
        }
        // A project folder has either structured asset buckets with real files,
        // a batch of exported clips directly inside it, or many jimeng-* export subfolders.
        const looksProject = (mediaDirs.length >= 1 && (videos >= 1 || images >= 2 || (docs >= 1 && mediaDirs.length >= 2))) || ownVideos >= 3 || (ownImages >= 4 && ownDocs >= 1) || expVids >= 3;
        if (!looksProject) continue;
        videos += expVids; images += expImgs;
        const layoutParts = mediaDirs.slice(0, 4);
        if (!layoutParts.length && expVids) layoutParts.push(expVids + ' 个导出片段目录');
        out.push({
          path: dir,
          name: base,
          hint: layoutParts.length ? layoutParts.join(' / ') : (ownVideos ? '根目录视频 ' + ownVideos + ' 个' : '根目录图片 ' + ownImages + ' 张'),
          videos, images, docs
        });
      } catch { /* ignore */ }
    }
  }
  // Prefer specific project folders (with videos) over broad containers
  out.sort((a, b) => (b.videos - a.videos) || (b.images - a.images) || naturalCmp(a.name, b.name));
  return out.slice(0, 40);
}
