import { useAuth } from './AuthContext';

export function LogoutButton() {
  const { signOut, user } = useAuth();

  if (!user) {
    return null;
  }

  return (
    <button className="logout-button"
      onClick={() => void signOut()}
    >
      Sign out
    </button>
  );
}
