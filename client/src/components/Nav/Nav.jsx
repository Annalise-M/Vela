import { NavLink } from 'react-router-dom';
import styles from './Nav.module.css';

function Nav() {
  return (
    <nav className={styles.nav} aria-label="Main navigation">
      <span className={styles.logo} aria-hidden="true">VELA</span>
      <ul className={styles.links} role="list">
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
