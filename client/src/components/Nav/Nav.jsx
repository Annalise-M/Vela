import { NavLink } from 'react-router-dom';
import styles from './Nav.module.css';

function Nav() {
  return (
    <nav className={styles.nav}>
      <span className={styles.logo}>VELA</span>
      <ul className={styles.links}>
        <li>
          <NavLink to="/" className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`} end>
            Dashboard
          </NavLink>
        </li>
        <li>
          <NavLink to="/tracking" className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}>
            Tracking
          </NavLink>
        </li>
        <li>
          <NavLink to="/history" className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}>
            History
          </NavLink>
        </li>
        <li>
          <NavLink to="/settings" className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}>
            Settings
          </NavLink>
        </li>
        <li>
          <NavLink to="/connect" className={({ isActive }) => `${styles.link} ${isActive ? styles.active : ''}`}>
            Connect
          </NavLink>
        </li>
      </ul>
    </nav>
  );
}

export default Nav;
