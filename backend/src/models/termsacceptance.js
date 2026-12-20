'use strict';
const { Model } = require('sequelize');

// #488: one version of the terms and the personal data policy that an account
// accepted, as the proof of its authorization (Ley 1581 de 2012, article 17 b).
// users keeps the last one for the gate of the terms (#376); this table keeps
// all of them. A row is never changed: it goes with its account.
module.exports = (sequelize, DataTypes) => {
    class TermsAcceptance extends Model {
        static associate(models) {
            TermsAcceptance.belongsTo(models.Usuario, { foreignKey: 'userId', as: 'user' });
        }
    }
    TermsAcceptance.init({
        id: {
            type: DataTypes.UUID,
            defaultValue: DataTypes.UUIDV4,
            primaryKey: true,
        },
        userId: {
            type: DataTypes.UUID,
            allowNull: false,
            field: 'user_id',
        },
        termsVersion: {
            type: DataTypes.STRING(20),
            allowNull: false,
            field: 'terms_version',
        },
        acceptedAt: {
            type: DataTypes.DATE,
            allowNull: false,
            field: 'accepted_at',
        },
        // A person with TI declared that the legal representative authorized
        // it, at the same moment; NULL for every other acceptance
        guardianConsentAt: {
            type: DataTypes.DATE,
            allowNull: true,
            field: 'guardian_consent_at',
        },
    }, {
        sequelize,
        modelName: 'TermsAcceptance',
        tableName: 'terms_acceptances',
        timestamps: false,
    });
    return TermsAcceptance;
};
