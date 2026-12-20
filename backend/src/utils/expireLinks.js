// #502, #546: expires the unused links of an account (verification links or
// recovery links) without locking any gap of the user_id index. An update by
// user_id would lock the gaps next to the links of the account (or where they
// would go, if it has none), and two requests at the same time that each lock
// a gap where the other one then inserts its new link end in a deadlock.
// The caller must lock the account before any read that locks nothing, like
// every request that uses or deletes its links does: then this read, which
// locks nothing, already sees all of them, and the update by id locks only
// those rows.
async function expireUnusedLinks(Model, userId, transaction) {
    const unused = await Model.findAll({
        attributes: ['id'],
        where: { userId, usedAt: null },
        transaction,
    });
    if (unused.length > 0) {
        await Model.update(
            { usedAt: new Date() },
            { where: { id: unused.map((link) => link.id) }, transaction }
        );
    }
}

module.exports = { expireUnusedLinks };
