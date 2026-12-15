import PhotoThumbnail from './PhotoThumbnail';
import { photoAlt, zonePhotoUrl } from '../utils/zonePhoto';

// HU-35 (#489): the small version of the photo of a zone, which opens the
// photo large. Lists and the map only download the small version; the large
// one only when it is opened. Without a photo, `fallback` or nothing (AC-06).
export default function ZonePhoto({ zone, className, imgClassName, fallback }) {
    return (
        <PhotoThumbnail
            src={zonePhotoUrl(zone, 'thumbnail')}
            largeSrc={zonePhotoUrl(zone, 'photo')}
            alt={photoAlt(zone?.name)}
            className={className}
            imgClassName={imgClassName}
            fallback={fallback}
        />
    );
}
