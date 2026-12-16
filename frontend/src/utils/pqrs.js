import { lengthOf } from './zoneRequest';
export const PQRS_TYPES = [
    { value: 'Petition', label: 'Petición' },
    { value: 'Complaint', label: 'Queja' },
    { value: 'Claim', label: 'Reclamo' },
    { value: 'Suggestion', label: 'Sugerencia' },
];

export const PQRS_STATUSES = [
    { value: 'New', label: 'Nueva' },
    { value: 'InReview', label: 'En revisión' },
    { value: 'Answered', label: 'Respondida' },
];

export const pqrsTypeLabel = (type) => PQRS_TYPES.find((item) => item.value === type)?.label ?? type;

export const pqrsStatusLabel = (status) => PQRS_STATUSES.find((item) => item.value === status)?.label ?? status;

export const cleanText = (text) => text.replace(/\p{Cc}/gu, (ch) => (/[\t\n\r]/.test(ch) ? ch : '')).trim();
export const countText = (text) => lengthOf(cleanText(text));
export function textError(text, limit, missing) {
    if (!/[^\s\p{Default_Ignorable_Code_Point}\p{Cc}\u2800]/u.test(text)) return missing;
    return countText(text) > limit ? 'El máximo es de ' + limit + ' caracteres.' : '';
}
