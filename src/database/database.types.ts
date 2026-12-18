import type { ColumnType, Generated } from 'kysely';

export interface Database {
  users: {
    id: Generated<number>;
    login: string;
    email: string;
    password_hash: string;
    age: number;
    description: string | null;
    balance: Generated<string>;
    deleted_at: ColumnType<Date | null>;
  };

  transfers: {
    idempotency_key: string;
    from_user_id: number;
    to_user_id: number;
    amount: string;
    sender_balance_after: string;
    created_at: Generated<Date>;
  };

  avatars: {
    id: Generated<number>;
    user_id: number;
    object_key: string;
    uploaded_at: Generated<Date>;
    deleted_at: Generated<Date | null>;
  };

  refresh_tokens: {
    session_id: string;
    token_hash: string;
    user_id: number;
    expires_at: Date;
  };
}
