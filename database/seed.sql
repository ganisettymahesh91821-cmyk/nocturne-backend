-- 1. Insert Mock Users
INSERT INTO users (id, email, is_onboarded, is_vip) VALUES
('d1a8e10c-9b1b-4cf7-9a4c-53538466e392', 'elena.marcus@nocturne.com', TRUE, TRUE),
('d2b9e20d-0c2c-5df8-ab5d-64649577f4a3', 'julian.vance@nocturne.com', TRUE, FALSE),
('d3c0e30e-1d3d-6ef9-bc6e-7575a688g5b4', 'sofia.rossi@nocturne.com', TRUE, TRUE)
ON CONFLICT (id) DO NOTHING;

-- 2. Insert Mock Profiles matching the app screens
INSERT INTO profiles (user_id, explore_mode, p1_name, p1_dob, p1_gender, p2_name, p2_dob, p2_gender, bio, desires, avatar_url, incognito_mode) VALUES
(
  'd1a8e10c-9b1b-4cf7-9a4c-53538466e392', 
  'couple', 
  'Elena', '1998-10-24', 'Woman', 
  'Marcus', '1995-04-12', 'Man',
  'Seeking genuine connections with open-minded creatives. We love art galleries, late night jazz, and discovering new vineyards.', 
  ARRAY['Polyamory', 'Sensual Exploration', 'Romantic Connection'], 
  'https://images.unsplash.com/photo-1516053359624-9b2ee03eec24?q=80&w=800&auto=format&fit=crop',
  FALSE
),
(
  'd2b9e20d-0c2c-5df8-ab5d-64649577f4a3', 
  'solo', 
  'Julian', '1992-08-18', 'Man', 
  NULL, NULL, NULL,
  'Looking for an elegant dynamic. I appreciate discretion, deep conversations, and exploring boundaries with trust.', 
  ARRAY['Kink & BDSM', 'Mentorship', 'Discreet Encounters'], 
  'https://images.unsplash.com/photo-1542385151-efd9000785a0?q=80&w=800&auto=format&fit=crop',
  FALSE
),
(
  'd3c0e30e-1d3d-6ef9-bc6e-7575a688g5b4', 
  'solo', 
  'Sofia', '1997-02-14', 'Woman', 
  NULL, NULL, NULL,
  'New to the lifestyle. Taking it slow, looking for a couple to guide me through this beautiful world.', 
  ARRAY['Sensual Exploration', 'Romantic Connection', 'Friendship & Community'], 
  'https://images.unsplash.com/photo-1534067783941-51c9c23ecefd?q=80&w=800&auto=format&fit=crop',
  FALSE
)
ON CONFLICT (user_id) DO NOTHING;

-- 3. Insert Mock Events
INSERT INTO events (id, title, date, location, image_url, category, is_locked, capacity) VALUES
(
  'e1a8e10c-9b1b-4cf7-9a4c-53538466e392',
  'Le Masque de Velours',
  '2026-10-24 22:00:00+00',
  'Secret Location • Paris',
  'https://images.unsplash.com/photo-1578736641330-3155e606cd40?q=80&w=600&auto=format&fit=crop',
  'Couples & VIPs',
  FALSE,
  50
),
(
  'e2b9e20d-0c2c-5df8-ab5d-64649577f4a3',
  'Nocturne: The Pairing',
  '2026-10-25 21:00:00+00',
  'Private Villa • Lake Como',
  'https://images.unsplash.com/photo-1517457373958-b7bdd4587205?q=80&w=600&auto=format&fit=crop',
  'Invite Only',
  TRUE,
  30
)
ON CONFLICT (id) DO NOTHING;
