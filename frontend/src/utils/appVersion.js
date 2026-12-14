// #508: Vite replaces this import with the text of the version when it builds
// the app, so nothing else of package.json reaches the browser
import { version } from '../../package.json';

// The name of a release, as its tag on GitHub: "0.5.0" is "v0.5", and a later
// fix such as "0.5.1" keeps its last number, "v0.5.1"
export function releaseName(fullVersion) {
    return `v${fullVersion.replace(/\.0$/, '')}`;
}

// The release this build belongs to, shown in the footer
export const APP_RELEASE = releaseName(version);
