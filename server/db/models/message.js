const { Model } = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class Message extends Model {
    static associate({ User, Like }) {
      this.belongsTo(User, { foreignKey: 'senderId', as: 'sender' });
      this.belongsTo(User, { foreignKey: 'receiverId', as: 'receiver' });

      // Связывает отметки по типу цели, без внешнего ключа.
      this.hasMany(Like, {
        foreignKey: 'targetId',
        constraints: false,
        scope: {
          targetType: 'Message',
        },
        as: 'likes',
      });
    }
  }
  Message.init(
    {
      id: {
        type: DataTypes.INTEGER,
        allowNull: false,
        primaryKey: true,
        autoIncrement: true,
      },
      senderId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        validate: {
          min: 1,
        },
      },
      receiverId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        validate: {
          min: 1,
        },
      },
      content: {
        type: DataTypes.TEXT,
        allowNull: false,
        validate: {
          len: [1, 2000],
          notEmpty: true,
        },
      },
      clientRequestId: {
        type: DataTypes.UUID,
        allowNull: true,
      },

      clientRequestHash: {
        type: DataTypes.STRING(64),
        allowNull: true,
      },
      isRead: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      isEdited: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      deletedBySender: {
        allowNull: false,
        type: DataTypes.BOOLEAN,
        defaultValue: false,
      },
      deletedByReceiver: {
        allowNull: false,
        type: DataTypes.BOOLEAN,
        defaultValue: false,
      },
    },

    {
      sequelize,
      modelName: 'Message',
      tableName: 'Messages',
      timestamps: true,
      defaultScope: {
        attributes: {
          exclude: ['clientRequestId', 'clientRequestHash'],
        },
      },
      createdAt: 'createdAt',
      updatedAt: 'updatedAt',
      // underscored: true,
      indexes: [
        { fields: ['senderId', 'createdAt'] },
        { fields: ['receiverId', 'createdAt'] },
        { fields: ['senderId', 'receiverId', 'createdAt'] },
      ],
    }
  );
  return Message;
};
