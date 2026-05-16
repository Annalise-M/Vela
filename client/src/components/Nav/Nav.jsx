import { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import styles from './Nav.module.css';

function Nav() {
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('vela-theme');
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const location = useLocation();
  const { user, logout } = useAuth();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('vela-theme', dark ? 'dark' : 'light');
  }, [dark]);

  return (
    <nav className={styles.nav} aria-label="Main navigation">
      <span className={styles.logo} aria-hidden="true">VELA</span>
      <div className={styles.navRight}>
        <button
          className={styles.themeToggle}
          onClick={() => setDark(d => !d)}
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {dark ? '☀' : '☾'}
        </button>
        {user && (
          <button
            className={styles.userBtn}
            onClick={logout}
            title={`Signed in as ${user.email}`}
            aria-label="Sign out"
          >
            {(user.name || user.email)[0].toUpperCase()}
          </button>
        )}
        <button
          className={styles.hamburger}
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-label="Toggle menu"
        >
          <span className={`${styles.bar} ${open ? styles.barOpen : ''}`} />
          <span className={`${styles.bar} ${open ? styles.barOpen : ''}`} />
          <span className={`${styles.bar} ${open ? styles.barOpen : ''}`} />
        </button>
      </div>
      <ul className={`${styles.links} ${open ? styles.linksOpen : ''}`} role="list">
        <li>
          <NavLink
            to="/"
            className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
            aria-current={({ isActive }) => isActive ? 'page' : undefined}
            end
          >
            Dashboard
          </NavLink>
        </li>
        <li>
          <NavLink
            to="/tracking"
            className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
            aria-current={({ isActive }) => isActive ? 'page' : undefined}
          >
            Tracking
          </NavLink>
        </li>
        <li>
          <NavLink
            to="/history"
            className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
            aria-current={({ isActive }) => isActive ? 'page' : undefined}
          >
            History
          </NavLink>
        </li>
        <li>
          <NavLink
            to="/settings"
            className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
            aria-current={({ isActive }) => isActive ? 'page' : undefined}
          >
            Settings
          </NavLink>
        </li>
        <li>
          <NavLink
            to="/connect"
            className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}
            aria-current={({ isActive }) => isActive ? 'page' : undefined}
          >
            Connect
          </NavLink>
        </li>
      </ul>
    </nav>
  );
}

export default Nav;
