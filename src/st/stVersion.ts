import { signal } from '@preact/signals';

/** 酒馆版本，从酒馆自己的 /version 读一次。没读到是空的。 */
export const stVersion = signal('');
let asked: Promise<void> | null = null;

export function loadStVersion(): Promise<void> {
  return asked ??= fetch('/version').then((r) => r.json())
    .then((v: { pkgVersion?: string }) => { if (v?.pkgVersion) stVersion.value = v.pkgVersion; })
    .catch(() => { asked = null; });
}
