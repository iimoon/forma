import type { DesignSnapshotV2 } from '../domain/template/model';
import { withoutColorMetadata } from '../domain/template/color-slots';
const urgent = new Set<string>();
export const previewDesignKey = (design: DesignSnapshotV2) => JSON.stringify(withoutColorMetadata(design));
export function markImmediatePreview(design: DesignSnapshotV2) { if (urgent.size >= 16)
    urgent.delete(urgent.values().next().value!); urgent.add(previewDesignKey(design)); }
export function schedulePreview(design: DesignSnapshotV2 | undefined, resolve: () => void) {
    let frame = 0, timer: ReturnType<typeof setTimeout> | undefined, cancelled = false;
    const key = design ? previewDesignKey(design) : '';
    const run = () => { if (!cancelled) {
        urgent.delete(key);
        resolve();
    } };
    // Give the optimistic commit one paint opportunity, then resolve. Typing stays
    // debounced. The marker survives StrictMode's cancelled effect setup.
    if (urgent.has(key))
        frame = requestAnimationFrame(() => { timer = setTimeout(run, 0); });
    else
        timer = setTimeout(run, 300);
    return () => { cancelled = true; cancelAnimationFrame(frame); if (timer !== undefined)
        clearTimeout(timer); };
}
