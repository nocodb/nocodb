import { match } from 'minimatch';

// ENABLE_PROFILER: comma-separated globs of profiler ids; `*` is every id but `DEBUG:*`.
// Dependency-free, so it can be read before the app module loads.
export function isProfilerEnabled(id: string) {
  const keys = process.env.ENABLE_PROFILER;
  if (!keys) return false;
  return keys
    .split(',')
    .map((k) => k.trim())
    .some((k) =>
      k === '*' ? !id.startsWith('DEBUG:') : match([id], k).length > 0,
    );
}
