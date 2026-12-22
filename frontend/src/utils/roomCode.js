export function normalizeRoomCode(value) {
    return value.trim().toLowerCase();
}

export function isValidRoomCode(value) {
    return /^[a-f0-9]{12}$/.test(value);
}
