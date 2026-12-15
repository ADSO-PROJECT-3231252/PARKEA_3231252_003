import { useState } from 'react';
import { removeZonePhoto } from '../services/zoneService';
import { translateError } from '../utils/errorMessages';

// HU-35 AC-01 (#489): removing the photo of a zone, with its confirmation.
// The administrator of the zone removes it in "Mi parqueadero" and the super
// admin in "Editar zona". onRemoved gets { alreadyGone: true } when someone
// removed it meanwhile (PHOTO_NOT_FOUND), which leaves the zone without a
// photo all the same.
export function useZonePhotoRemoval(zoneId, onRemoved) {
    const [open, setOpen] = useState(false);
    const [removing, setRemoving] = useState(false);
    const [error, setError] = useState('');

    const openDialog = () => {
        setError('');
        setOpen(true);
    };

    // ConfirmDialog turns its buttons off while it confirms, and ignores
    // Escape and the background, so a second click never arrives here
    const confirm = async () => {
        setRemoving(true);
        setError('');
        let alreadyGone = false;
        try {
            await removeZonePhoto(zoneId);
        } catch (err) {
            const code = err.response?.data?.code;
            if (code !== 'PHOTO_NOT_FOUND') {
                setError(translateError(code));
                setRemoving(false);
                return;
            }
            alreadyGone = true;
        }
        setRemoving(false);
        setOpen(false);
        onRemoved({ alreadyGone });
    };

    return {
        openDialog,
        dialogProps: {
            open,
            variant: 'danger',
            title: '¿Quitar la foto?',
            confirmLabel: 'Quitar foto',
            confirming: removing,
            error,
            onConfirm: confirm,
            onCancel: () => setOpen(false),
        },
    };
}
