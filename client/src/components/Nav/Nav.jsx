import { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import styles from './Nav.module.css';

function Nav() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  return (
    <nav className={styles.nav} aria-label="Main navigation">
      <span className={styles.logo} aria-hidden="true">VELA</span>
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
