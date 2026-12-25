// Keep this separate from remote checks. A filename or hash never enters a shared URL.
export async function sha256(file) {
  if (!file.size) throw Error('Choose a nonempty file.');
  if (file.size > 50 * 1024 ** 2) throw Error('File exceeds 50 MiB. Use the CLI for this archive.');
  if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or the Swift CLI to compute a checksum.');
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function compare(actual, expected) {
  const value = expected.trim().toLowerCase();
  if (!value) return 'Paste the expected SHA-256 to compare.';
  if (!/^[a-f0-9]{64}$/.test(value)) return 'Expected SHA-256 must contain 64 hexadecimal characters.';
  return actual === value ? 'Match' : 'Mismatch';
}

export function setupLocal(id) {
  const picker = id('archive'), expected = id('expected'), output = id('comparison');
  let revision = 0, digest, label;
  function render() {
    if (!digest) return;
    const status = compare(digest, expected.value);
    output.dataset.state = status.toLowerCase();
    output.textContent = status + ' · ' + label + '\nSHA-256  ' + digest;
  }
  async function select(file, name) {
    const task = ++revision;
    digest = null;
    label = name;
    output.dataset.state = '';
    output.textContent = file ? 'Calculating SHA-256…' : '';
    if (!file) return;
    try {
      const value = await sha256(file);
      if (task !== revision) return;
      digest = value;
      render();
    } catch (error) {
      if (task === revision) output.textContent = error.message;
    }
  }
  let sample = false;
  picker.onchange = () => {
    if (sample) expected.value = '';
    sample = false;
    select(picker.files[0], picker.files[0]?.name);
  };
  expected.oninput = render;
  for (const key of ['match', 'different']) {
    id(key).onclick = () => {
      picker.value = '';
      sample = true;
      expected.value = key === 'match'
        ? 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
        : '0'.repeat(64);
      select(new Blob(['abc']), 'Sample text “abc” (3 bytes)');
    };
  }
  function openLocal() {
    if (location.hash === '#local') id('local').open = true;
  }
  window.addEventListener('hashchange', openLocal);
  openLocal();
}
