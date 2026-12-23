// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
import { spawn } from "node:child_process";
import { copyFile, cp, link, lstat, mkdtemp, readFile, rename, rm, rmdir, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const picker = fileURLToPath(new URL("./pick-files.ps1", import.meta.url));
const maxText = 1024 * 1024;

function run(program, args, input, env = process.env, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { windowsHide: true, env, cwd, stdio: ["pipe", "pipe", "pipe"] });
    const stdout = [], stderr = [];
    child.on("error", reject);
    child.stdout.on("data", chunk => stdout.push(chunk));
    child.stderr.on("data", chunk => stderr.push(chunk));
    child.stdin.on("error", error => { if (error.code !== "EPIPE") reject(error); });
    child.on("close", code => resolve({ code,
      out: Buffer.concat(stdout).toString("utf8").trim(),
      err: Buffer.concat(stderr).toString("utf8").trim(),
    }));
    child.stdin.end(input);
  });
}

function checked(result, fallback) {
  if (result.code !== 0) throw new Error(result.err || result.out || fallback);
  return result.out;
}

async function sshAlias(machine) {
  const response = await run("hc", ["machine", "ls", "--json"]);
  const machines = JSON.parse(checked(response, "Could not read SSH devices")).machines;
  const target = machines.find(item => item.name === machine && !item.via)?.target;
  if (typeof target !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(target)) {
    throw new Error("This device needs a direct SSH config alias for file transfer.");
  }
  return target;
}

function remote(machine, script, args, input) {
  return run("hc", [
    "exec", "--on", machine, "--timeout", "30",
    ...(input !== undefined ? ["--stdin"] : []),
    "--", "sh", "-c", script, "herdr-files", ...args,
  ], input);
}

function sftpPath(value) {
  if (/[\x00-\x1f\x7f]/.test(value)) throw new Error("This path contains unsupported control characters.");
  return '"' + value.replace(/["\\]/g, char => "\\" + char) + '"';
}

async function withLocalStage(operation) {
  const folder = await mkdtemp(path.join(tmpdir(), "herdr-transfer-"));
  const file = path.join(folder, "payload");
  try { return await operation(file, sftpPath(file.replace(/\\/g, "/"))); }
  finally {
    await unlink(file).catch(() => {});
    await rmdir(folder).catch(() => {});
  }
}

function sftp(alias, command, cwd) {
  return run("sftp.exe", ["-q", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "-b", "-", alias],
    command + "\n", process.env, cwd);
}

async function pick(mode, { suggestion = "", title = "" } = {}) {
  const script = await readFile(picker, "utf8");
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const result = await run("powershell.exe", [
    "-NoProfile", "-STA", "-EncodedCommand", encoded,
  ], undefined, {
    ...process.env,
    HERDR_PICK_MODE: mode,
    HERDR_PICK_SUGGESTION: suggestion,
    HERDR_PICK_TITLE: title,
  });
  return JSON.parse(checked(result, "Could not open the Windows file dialog"));
}

function remotePath(value) {
  if (!value.startsWith("/") || /[\x00-\x1f\x7f]/.test(value)) {
    throw new Error("Choose a normal absolute path in the SSH space.");
  }
  return path.posix.normalize(value);
}

async function copyToSsh(machine, alias, target, file, name) {
  const destination = path.posix.join(target, name);
  const stage = checked(await remote(machine, 'mktemp -d -- "$1/.herdr-upload.XXXXXXXX"', [target]), "Could not create a transfer directory");
  if (!stage.startsWith(path.posix.join(target, ".herdr-upload.")) ||
      !/^\.herdr-upload\.[A-Za-z0-9]+$/.test(path.posix.basename(stage))) {
    throw new Error("Unexpected remote transfer path.");
  }
  const payload = path.posix.join(stage, "payload");
  try {
    await withLocalStage(async (localFile, batchPath) => {
      // A fixed basename keeps SFTP's wildcard handling away from user filenames.
      try { await link(file, localFile); }
      catch { await copyFile(file, localFile, constants.COPYFILE_EXCL); }
      checked(await sftp(alias, "put " + batchPath + " " + sftpPath(payload)), "Upload failed");
    });
    const result = await remote(machine, [
      'if [ -e "$2" ] || [ -L "$2" ]; then exit 17; fi',
      'ln -T -- "$1" "$2" && exit 0',
      'if [ -e "$2" ] || [ -L "$2" ]; then exit 17; fi',
      'exit 1',
    ].join("\n"), [payload, destination]);
    if (result.code === 17) return false;
    checked(result, "Could not move the upload into the destination");
    return true;
  } finally {
    await remote(machine, 'rm -f -- "$1/payload"\nrmdir -- "$1"', [stage]).catch(() => {});
  }
}

async function exists(file) {
  try { await lstat(file); return true; }
  catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function installLocalFolder(dest, populate) {
  if (await exists(dest)) return false;
  const stage = await mkdtemp(path.join(path.dirname(dest), ".herdr-transfer-"));
  const payload = path.join(stage, "payload");
  try {
    await populate(payload, stage);
    try {
      await rename(payload, dest);
      return true;
    } catch (error) {
      if (await exists(dest)) return false;
      throw error;
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

async function uploadFolder(machine, alias, target, source, name) {
  const destination = path.posix.join(target, name);
  const stage = checked(await remote(machine, 'mktemp -d -- "$1/.herdr-upload.XXXXXXXX"', [target]),
    "Could not create a transfer directory");
  if (path.posix.dirname(stage) !== target || !/^\.herdr-upload\.[A-Za-z0-9]+$/.test(path.posix.basename(stage))) {
    throw new Error("Unexpected remote transfer path.");
  }
  const payload = path.posix.join(stage, "payload");
  try {
    checked(await sftp(alias, "cd " + sftpPath(stage) + "\nput -R . payload", source), "Folder upload failed");
    const result = await remote(machine, [
      'mv -nT -- "$1" "$2" || exit 1',
      'if [ -d "$1" ]; then exit 17; fi',
    ].join("\n"), [payload, destination]);
    if (result.code === 17) return false;
    checked(result, "Could not move the uploaded folder into the destination");
    return true;
  } finally {
    await remote(machine, 'rm -rf -- "$1/payload"\nrmdir -- "$1"', [stage]).catch(() => {});
  }
}

async function importFiles(machine, folder, type) {
  const target = machine ? remotePath(folder) : folder;
  const alias = machine ? await sshAlias(machine) : null;
  const title = machine ? "Upload to " + machine + ": " + target : "Import into " + target;
  const directory = type === "folder";
  const picked = await pick(directory ? "folder" : "open", { title });
  const files = directory ? (picked ? [picked] : []) : picked;
  if (!files.length) return { cancelled: true };
  const added = [], skipped = [], failed = [];
  for (const file of files) {
    const name = path.basename(file);
    try {
      if (!name) throw new Error("Choose a folder inside the drive.");
      if (directory) {
        const copied = machine
          ? await uploadFolder(machine, alias, target, file, name)
          : await installLocalFolder(path.join(target, name),
            payload => cp(file, payload, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true }));
        if (!copied) { skipped.push(name); continue; }
      } else if (machine) {
        const copied = await copyToSsh(machine, alias, target, file, name);
        if (!copied) { skipped.push(name); continue; }
      } else {
        await copyFile(file, path.join(target, name), constants.COPYFILE_EXCL);
      }
      added.push(name);
    } catch (error) {
      if (error.code === "EEXIST") skipped.push(name);
      else failed.push({ name, reason: error.message });
    }
  }
  return { added, skipped, failed };
}

function checkWindowsName(name) {
  if (!name || /[\\/:*?"<>|\x00-\x1f\x7f]|[. ]$/.test(name) ||
      /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)) {
    throw new Error("Windows cannot save a folder entry named " + JSON.stringify(name) + ".");
  }
}

async function downloadFolder(machine, file) {
  const source = machine ? remotePath(file) : file;
  const name = machine ? path.posix.basename(source) : path.basename(source);
  checkWindowsName(name);
  const parent = await pick("folder", { title: "Choose where to save “" + name + "”" });
  if (!parent) return { cancelled: true };
  const dest = path.join(parent, name);

  const copied = await installLocalFolder(dest, async (payload, stage) => {
    if (!machine) {
      await cp(source, payload, { recursive: true, force: false, errorOnExist: true, verbatimSymlinks: true });
      return;
    }
    const alias = await sshAlias(machine);
    const listing = checked(await remote(machine, 'cd -- "$1" && find . -mindepth 1 -print0', [source]),
      "Could not read the folder");
    if (listing && !listing.endsWith("\0")) throw new Error("Could not read the complete folder listing.");
    const seen = new Set();
    for (const entry of listing.split("\0").filter(Boolean)) {
      if (!entry.startsWith("./")) throw new Error("Unexpected folder entry.");
      const relative = entry.slice(2);
      checkWindowsName(path.posix.basename(relative));
      const key = relative.toUpperCase();
      if (seen.has(key)) throw new Error("Windows cannot save entries that differ only by letter case: " + relative);
      seen.add(key);
    }
    checked(await sftp(alias, "cd " + sftpPath(source) + "\nget -R . payload", stage), "Folder download failed");
  });
  if (!copied) throw new Error("That name already exists in the selected destination.");
  return { saved: dest };
}

async function download(machine, file) {
  if (!machine) {
    const dest = await pick("save", { suggestion: path.basename(file), title: "Save a copy" });
    if (!dest) return { cancelled: true };
    try { await copyFile(file, dest, constants.COPYFILE_EXCL); }
    catch (error) {
      if (error.code === "EEXIST") throw new Error("A file with that name already exists. Choose a new name.");
      throw error;
    }
    return { saved: dest };
  }
  const source = remotePath(file);
  const alias = await sshAlias(machine);
  const dest = await pick("save", { suggestion: path.posix.basename(source), title: "Download from " + machine });
  if (!dest) return { cancelled: true };
  const stage = checked(await remote(machine, 'mktemp -d /tmp/.herdr-download.XXXXXXXX', []), "Could not create a transfer directory");
  if (!/^\/tmp\/\.herdr-download\.[A-Za-z0-9]+$/.test(stage)) throw new Error("Unexpected remote transfer path.");
  const payload = path.posix.join(stage, "payload");
  try {
    checked(await remote(machine, '[ -f "$1" ] && ln -s -- "$1" "$2"', [source, payload]), "The file is no longer available");
    await withLocalStage(async (localFile, batchPath) => {
      checked(await sftp(alias, "get " + sftpPath(payload) + " " + batchPath), "Download failed");
      await copyFile(localFile, dest, constants.COPYFILE_EXCL);
    });
  } catch (error) {
    if (error.code === "EEXIST") throw new Error("A file with that name already exists. Choose a new name.");
    throw error;
  } finally {
    await remote(machine, 'rm -f -- "$1/payload"\nrmdir -- "$1"', [stage]).catch(() => {});
  }
  return { saved: dest };
}

const saveScript = [
  "set -eu",
  'file=$(readlink -f -- "$1")',
  '[ -f "$file" ] && [ -w "$file" ] || { printf "%s\\n" "The file is missing or is not writable." >&2; exit 1; }',
  'parent=$(dirname -- "$file")',
  'umask 077',
  'backup_root="${HOME:?}/.config/herdr-app/remote-save-backups"',
  'mkdir -p -- "$backup_root"',
  'key=$(printf "%s" "$file" | sha256sum)',
  'key=${key%% *}',
  '[ "${#key}" = 64 ] || exit 1',
  'backup="$backup_root/$key.bak"',
  'stage=$(mktemp -d -- "$parent/.herdr-save.XXXXXXXX")',
  'pending=',
  'trap \'if [ -n "$pending" ]; then rm -f -- "$pending"; fi; rm -f -- "$stage/expected" "$stage/updated"; rmdir -- "$stage"\' EXIT',
  'IFS= read -r expected',
  'IFS= read -r updated',
  'printf "%s" "$expected" | base64 -d > "$stage/expected"',
  'printf "%s" "$updated" | base64 -d > "$stage/updated"',
  'exec 9< "$parent"',
  'flock -w 5 9 || { printf "%s\\n" "Remote save lock unavailable. Retry after other saves finish." >&2; exit 1; }',
  'chmod --reference="$file" "$stage/updated"',
  'if ! cmp -s -- "$stage/expected" "$file"; then exit 17; fi',
  'if [ "$(readlink -f -- "$1")" != "$file" ]; then exit 17; fi',
  'pending=$(mktemp -- "$backup_root/save.XXXXXXXX")',
  'cp -- "$file" "$pending"',
  'cmp -s -- "$stage/expected" "$pending" || exit 17',
  'mv -fT -- "$pending" "$backup"',
  'pending=',
  '[ "$(readlink -f -- "$1")" = "$file" ] && cmp -s -- "$backup" "$file" || exit 17',
  'mv -fT -- "$stage/updated" "$file"',
  'printf "%s\\n" "$backup"',
].join("\n");

async function save(machine, file, expectedFile, updatedFile) {
  const [expected, updated] = await Promise.all([readFile(expectedFile), readFile(updatedFile)]);
  if (expected.length > maxText || updated.length > maxText) throw new Error("Text file exceeds 1 MiB.");
  const input = expected.toString("base64") + "\n" + updated.toString("base64") + "\n";
  const result = await remote(machine, saveScript, [remotePath(file)], input);
  if (result.code === 17) throw new Error("The file changed on disk. Reload before saving.");
  return { saved: true, backup: checked(result, "Remote save failed") };
}

async function cleanEditFiles(...drafts) {
  for (const draft of drafts) {
    if (typeof draft === "string" && /^\.herdr-edit-[a-z0-9-]+\.(original|updated)$/.test(path.basename(draft))) {
      await unlink(draft).catch(() => {});
    }
  }
}

const [action, machineArg, file, expectedFile, updatedFile] = process.argv.slice(2);
const machine = machineArg || null;
try {
  let result;
  if (action === "import") result = await importFiles(machine, file, expectedFile);
  else if (action === "download") result = await (expectedFile === "folder" ? downloadFolder(machine, file) : download(machine, file));
  else if (action === "save") {
    try { result = await save(machine, file, expectedFile, updatedFile); }
    finally { await cleanEditFiles(expectedFile, updatedFile); }
  } else if (action === "clean-edit") {
    await cleanEditFiles(expectedFile, updatedFile);
    result = {};
  }
  else throw new Error("Unknown file operation.");
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  process.stderr.write(error.message);
  process.exitCode = 1;
}
