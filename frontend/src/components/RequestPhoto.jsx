import { useEffect, useState } from 'react';
import PhotoThumbnail from './PhotoThumbnail';
import { getMyRequestPhoto } from '../services/zoneRequestService';
import { photoAlt } from '../utils/zonePhoto';

// HU-35 (#489): the photo of a request while it is Pending. It is private, so
// it is read with the token, and the large one only when it is opened. load
// reads it: the account reads its own (services/zoneRequestService.js) and
// the super admin any of them (services/adminService.js). Until the small
// version is read it shows `loading`, and `fallback` if it cannot be read.
export default function RequestPhoto({ requestId, name, className, load = getMyRequestPhoto, loading = null, fallback = null }) {
    // The small version as a data: address, of the request it was read for
    const [thumbnail, setThumbnail] = useState({ requestId: null, src: null });

    useEffect(() => {
        let current = true;
        load(requestId, 'thumbnail').then(
            (src) => {
                if (current) setThumbnail({ requestId, src });
            },
            () => {
                if (current) setThumbnail({ requestId, src: null });
            },
        );
        return () => {
            current = false;
        };
    }, [requestId, load]);

    if (thumbnail.requestId !== requestId) return loading;

    return (
        <PhotoThumbnail
            src={thumbnail.src}
            loadLarge={() => load(requestId, 'photo')}
            alt={photoAlt(name)}
            className={className}
            fallback={fallback}
        />
    );
}
