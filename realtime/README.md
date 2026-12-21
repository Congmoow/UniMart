# UniMart realtime gateway

Go WebSocket gateway for chat. Clients connect to `/ws?token=<access JWT>&sessionId=<id>`.

- Verifies HS256 JWT signature/expiry and rejects revoked `jti` via Redis `auth:denylist:<jti>`.
- Confirms the user is the buyer or seller in the requested `chat_session` before upgrading.
- Subscribes to Redis `unimart:chat:session:*` and fans out messages to clients of the matching session.
- The Go API publishes `{type:"message", sessionId, message}` after persisting chat messages.
