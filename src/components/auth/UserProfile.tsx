import { useAuth } from './AuthContext';

export function UserProfile() {
  const { user } = useAuth();

  if (!user) {
    return null;
  }

  return (
    <div className="user-chip">
      <span className="avatar" aria-hidden="true">
        {(user.user_metadata.full_name ?? user.email ?? 'U').charAt(0).toUpperCase()}
      </span>
      <span>
        <strong>{user.user_metadata.full_name ?? 'Recruitment System user'}</strong>
        <small>{user.email}</small>
      </span>
    </div>
  );
}
