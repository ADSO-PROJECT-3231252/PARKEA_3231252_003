'use strict';

const { hasOffensiveWord } = require('./offensiveWords');

const MAX_LENGTH = 500;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\u2800]/gu;

// HU-36: remove control characters except tabs and line breaks.
// Invisible characters alone do not make a visible comment or reply.
// Keep compound emojis intact.
function normalizeReviewText(value) {
    if (value == null) return null;
    if (typeof value !== 'string') return value;

    const text = value
        .replace(/\p{Cc}/gu, (char) =>
            ['\t', '\n', '\r'].includes(char) ? char : '',
        )
        .trim();

    return /^[\s\p{Default_Ignorable_Code_Point}\p{Cc}\u2800]*$/u.test(text)
        ? null
        : text;
}

// HU-36: an invisible character can be inside a word or between two words,
// so the text is cut at each one and every run of pieces is checked joined.
// What is saved does not change, so compound emojis stay whole.
function hasHiddenOffensiveWord(text) {
    const pieces = text.split(INVISIBLE);

    for (let start = 0; start < pieces.length; start += 1) {
        let joined = '';

        for (let end = start; end < pieces.length; end += 1) {
            joined += pieces[end];

            if (hasOffensiveWord(joined)) return true;
        }
    }

    return false;
}

// HU-36: comments and administrator replies share the same
// length limit and offensive word filter.
function validateText(value, field, required) {
    const text = normalizeReviewText(value);

    if (text === null) {
        return required
            ? { path: field, msg: `${field} is required` }
            : null;
    }

    if (typeof text !== 'string') {
        return {
            path: field,
            msg: `${field} must be a string`,
        };
    }

    if ([...text].length > MAX_LENGTH) {
        return {
            path: field,
            msg: `${field} must be at most ${MAX_LENGTH} characters`,
        };
    }

    if (hasOffensiveWord(value) || hasHiddenOffensiveWord(text)) {
        return {
            path: field,
            msg: `${field} contains a word that is not allowed`,
        };
    }

    return null;
}

function validateReview(body) {
    const errors = [];
    const rating = body?.rating;

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        errors.push({
            path: 'rating',
            msg: 'rating must be an integer between 1 and 5',
        });
    }

    const commentError = validateText(body?.comment, 'comment', false);

    if (commentError) {
        errors.push(commentError);
    }

    return errors;
}

function validateReply(body) {
    const replyError = validateText(body?.reply, 'reply', true);

    return replyError ? [replyError] : [];
}

module.exports = {
    normalizeReviewText,
    validateReview,
    validateReply,
};
