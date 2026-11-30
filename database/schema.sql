CREATE DATABASE IF NOT EXISTS portfolio_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE portfolio_db;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_salt VARCHAR(64) NOT NULL,
  password_hash VARCHAR(256) NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'owner',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS profiles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  greeting VARCHAR(120),
  role_line1 VARCHAR(120),
  role_line2 VARCHAR(120),
  location_city VARCHAR(120),
  location_country VARCHAR(120),
  disciplines_json JSON,
  hero_image VARCHAR(255),
  about_eyebrow_first VARCHAR(80),
  about_eyebrow_second VARCHAR(80),
  about_headline VARCHAR(255),
  about_subheadline TEXT,
  about_bio TEXT,
  education VARCHAR(255),
  college VARCHAR(255),
  school VARCHAR(255),
  degree_period VARCHAR(80),
  graduation_year VARCHAR(32),
  location_full VARCHAR(180),
  email VARCHAR(190),
  phone VARCHAR(64),
  github_url VARCHAR(255),
  linkedin_handle VARCHAR(120),
  skills_json JSON,
  spoken_languages_json JSON,
  stats_json JSON,
  CONSTRAINT fk_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS projects (
  id VARCHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  category VARCHAR(160) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  image VARCHAR(255),
  focus_title VARCHAR(120),
  focus_tags_json JSON,
  tech_stack VARCHAR(255),
  languages_json JSON,
  repo_url VARCHAR(255),
  live_url VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_projects_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS journey (
  id VARCHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  number_label VARCHAR(16),
  title VARCHAR(220) NOT NULL,
  description TEXT,
  company VARCHAR(160),
  period VARCHAR(80),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_journey_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS achievements (
  id VARCHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  title VARCHAR(220) NOT NULL,
  issuer VARCHAR(160),
  year VARCHAR(64),
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_achievements_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS interests (
  id VARCHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_interests_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS messages (
  id VARCHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL,
  subject VARCHAR(220),
  message TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_messages_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
