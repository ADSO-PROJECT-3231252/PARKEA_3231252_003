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

export const pqrsTypeLabel = (type) =>
    PQRS_TYPES.find((item) => item.value === type)?.label ?? type;

export const pqrsStatusLabel = (status) =>
    PQRS_STATUSES.find((item) => item.value === status)?.label ?? status;
