import { Profiler, type ReactNode, type ProfilerOnRenderCallback } from 'react';
// Local development evidence only. No invoice values or telemetry are captured.
const record: ProfilerOnRenderCallback = (id, phase, actualDuration, baseDuration, startTime, commitTime) => {
    if (!import.meta.env.DEV)
        return;
    const node = document.documentElement;
    const previous = JSON.parse(node.dataset.canvasProfile ?? '[]') as object[];
    node.dataset.canvasProfile = JSON.stringify([...previous.slice(-59), { id, phase, actualDuration, baseDuration, startTime, commitTime }]);
};
export function CanvasProfiler({ children }: {
    children: ReactNode;
}) {
    return <Profiler id="invoice-canvas" onRender={record}>{children}</Profiler>;
}
