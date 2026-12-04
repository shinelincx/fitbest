DELETE FROM user_identities AS identity
USING users AS account
WHERE identity.user_id = account.id
  AND identity.type = 'phone'
  AND account.status = 'deleted';
