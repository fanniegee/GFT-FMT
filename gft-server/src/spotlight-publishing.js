import { createHash, randomUUID } from 'node:crypto';

const kinds = new Set(['book','audio','film','drama','comedy','video']);
const destinations = { book:'library', audio:'library', film:'tv', drama:'tv', comedy:'tv', video:'tv' };
const tvFaces = {
  sports_world: { label:"Guvaza Sports World", classes:new Map([["SPORT_SOCCER","Soccer"],["SPORT_NETBALL","Netball"],["SPORT_RUGBY","Rugby"],["SPORT_CRICKET","Cricket"],["SPORT_GOLF","Golf"],["SPORT_TENNIS","Tennis"],["SPORT_ATHLETICS","Athletics"],["SPORT_BASKETBALL","Basketball"],["SPORT_SWIMMING","Swimming"],["SPORT_BOXING_COMBAT","Boxing & Combat"],["SPORT_MOTORSPORT","Motorsport"],["SPORT_MORE","More Sports"]]) },
  sports_news: { label:"World Sports News", classes:new Map([["NEWS_MATCH_REPORTS","Match Reports"],["NEWS_TRANSFERS","Transfers"],["NEWS_AFRICAN_SPORTS","African Sports"],["NEWS_INTERNATIONAL","International"],["NEWS_INTERVIEWS","Interviews"],["NEWS_ANALYSIS","Analysis"],["NEWS_FIXTURES_RESULTS","Fixtures & Results"],["NEWS_VIDEO_REPORTS","Video Reports"]]) },
  world_music: { label:"World Music Channel", classes:new Map([["MUSIC_AFRICAN_TRADITIONAL","African Traditional"],["MUSIC_SUNGURA_CHIMURENGA","Sungura & Chimurenga"],["MUSIC_AMAPIANO_AFROBEAT","Amapiano & Afrobeat"],["MUSIC_GOSPEL_SPIRITUAL","Gospel & Spiritual"],["MUSIC_POP","Pop"],["MUSIC_ROCK_METAL","Rock & Metal"],["MUSIC_HIP_HOP_RAP","Hip-Hop & Rap"],["MUSIC_RNB_SOUL","R&B & Soul"],["MUSIC_JAZZ_BLUES","Jazz & Blues"],["MUSIC_REGGAE_DANCEHALL","Reggae & Dancehall"],["MUSIC_CLASSICAL_OPERA","Classical & Opera"],["MUSIC_ELECTRONIC_DANCE","Electronic & Dance"],["MUSIC_COUNTRY_FOLK","Country & Folk"],["MUSIC_LATIN_CARIBBEAN","Latin & Caribbean"],["MUSIC_ASIAN","Asian Music"],["MUSIC_MORE_GENRES","More Genres"],["MUSIC_TALENT_SHOWCASES","Music Talent Showcases"],["MUSIC_AWARD_EVENTS","Music Awards & Events"]]) },
  world_religion: { label:"World Religious Channel", classes:new Map([["REL_CHRISTIANITY","Christianity"],["REL_ISLAM","Islam"],["REL_HINDU_TRADITIONS","Hindu traditions"],["REL_BUDDHISM","Buddhism"],["REL_JUDAISM","Judaism"],["REL_SIKHISM","Sikhism"],["REL_BAHAI_FAITH","Baháʼí Faith"],["REL_INDIGENOUS_TRADITIONS","Indigenous traditions"],["REL_AFRICAN_TRADITIONS","African and traditional religions"]]) },
  movie_world: { label:"Movie World", classes:new Map([["FILM_ACTION","Action"],["FILM_ADVENTURE","Adventure"],["FILM_DRAMA","Drama"],["FILM_COMEDY","Comedy"],["FILM_ROMANCE","Romance"],["FILM_THRILLER","Thriller"],["FILM_MYSTERY","Mystery"],["FILM_SCIENCE_FICTION","Science Fiction"],["FILM_FANTASY","Fantasy"],["FILM_HORROR","Horror"],["FILM_CRIME","Crime"],["FILM_FAMILY","Family"],["FILM_HISTORICAL","Historical"],["FILM_BIOGRAPHY","Biography"],["FILM_MUSICAL","Musical"],["FILM_SHORT_FILMS","Short Films"]]) },
  drama_lab: { label:"The Drama Lab", classes:new Map([["DRAMA_THEATRE_STAGE","Theatre & Stage Plays"],["DRAMA_ACTING_PERFORMANCE","Acting & Performance"],["DRAMA_TRADITIONAL_STORYTELLING","Traditional Storytelling"],["DRAMA_BEHIND_SCENES","Behind the Scenes"],["DRAMA_PLAYWRITING_SCRIPTS","Playwriting & Scripts"],["DRAMA_EDUCATION","Drama Education"],["DRAMA_COMEDY_HUMOUR","Comedy & Humour"],["DRAMA_REALITY_COMPETITIONS","Reality & Competition Shows"],["DRAMA_TALENT_SHOWCASES","Talent Showcases"],["DRAMA_PERFORMANCE_AWARDS","Theatre & Performance Awards"]]) },

  business_enterprise: { label:"Business & Enterprise TV", classes:new Map([["BUS_ENTREPRENEURSHIP","Entrepreneurship"],["BUSINESS_NEWS","Business News"],["BUS_ADVERTISING","Advertising"],["BUS_MARKETING","Marketing"],["BUS_INVESTMENT_EDU","Investment Education"],["BUS_FINANCE_LITERACY","Finance & Financial Literacy"],["BUS_AGRI_ENTERPRISE","Agriculture Business"],["BUS_SMALL_ENTERPRISE","Small Businesses"]]) },
  lifestyle_living: { label:"Lifestyle & Living", classes:new Map([["LIFE_FASHION","Fashion"],["LIFE_BEAUTY","Beauty"],["LIFE_FOOD","Food & Cuisine"],["LIFE_COOKING","Cooking"],["LIFE_TRAVEL","Travel"],["LIFE_HOME_IMPROVEMENT","Home Improvement"],["LIFE_FAMILY_LIVING","Family Living"]]) },
  technology_innovation: { label:"Technology & Innovation", classes:new Map([["TECH_NEWS","Technology News"],["TECH_AI","Artificial Intelligence"],["TECH_DIGITAL_SKILLS","Digital Skills"],["TECH_INVENTIONS","Inventions"],["TECH_SCIENCE","Science"],["TECH_INNOVATION","Innovation"]]) },
  documentary_world: { label:"Documentary World", classes:new Map([["DOC_HISTORY","History"],["DOC_BIOGRAPHY","Biography"],["DOC_WILDLIFE","Wildlife"],["DOC_NATURE","Nature"],["DOC_SOCIETY","Society"],["DOC_INVESTIGATIVE","Investigative Documentaries"],["DOC_CULTURE_HERITAGE","Culture & Heritage"]]) },
  children_family: { label:"Children & Family TV", classes:new Map([["CHILD_PROGRAMMES","Children's Programmes"],["CHILD_CARTOONS","Cartoons & Animation"],["CHILD_STORYTELLING","Storytelling"],["CHILD_FAMILY_ENT","Family Entertainment"],["CHILD_EDU_ENT","Educational Entertainment"]]) },
  wildlife_safari: { label:"Wildlife & Safari TV", classes:new Map([["WILD_SAFARI_EXPEDITIONS","Safari Expeditions"],["WILD_ANIMAL_BEHAVIOUR","Animal Behaviour"],["WILD_BIRDS","Birdlife & Birdwatching"],["WILD_MARINE","Marine Wildlife"],["WILD_BIG_CATS","Big Cats & Predators"],["WILD_CONSERVATION","Wildlife Conservation"],["WILD_PHOTOGRAPHY","Wildlife Photography"],["WILD_NATURE_TRAILS","Nature Trails & Habitats"]]) },
  travel_discovery: { label:"Travel & Discovery TV", classes:new Map([["TRAVEL_WORLD_DESTINATIONS","World Destinations"],["TRAVEL_AFRICAN_DESTINATIONS","African Destinations"],["TRAVEL_ADVENTURES","Travel Adventures"],["TRAVEL_CULTURES","Cultures & Traditions"],["TRAVEL_HOTELS_RESORTS","Hotels & Resorts"],["TRAVEL_CULINARY","Food & Culinary Journeys"],["TRAVEL_HERITAGE","Historical Sites & Heritage"],["TRAVEL_GUIDES","Travel Guides & Experiences"]]) },
  agriculture_environment: { label:"Agriculture & Environment TV", classes:new Map([["AGRI_CROP","Crop Production"],["AGRI_LIVESTOCK","Livestock"],["AGRI_COMMERCIAL","Commercial Farming"],["AGRI_BUSINESS","Agribusiness"],["AGRI_CONSERVATION","Conservation"],["AGRI_CLIMATE","Climate & Environment"]]) },
  health_wellness: { label:"Health & Wellness TV", classes:new Map([["HEALTH_EDUCATION","Health Education"],["HEALTH_FITNESS","Fitness"],["HEALTH_NUTRITION","Nutrition"],["HEALTH_MENTAL_WELLBEING","Mental Wellbeing"],["HEALTH_PUBLIC_AWARENESS","Public Health Awareness"]]) },
  news_current_affairs: { label:"News & Current Affairs", classes:new Map([["CURRENT_NATIONAL","National News"],["CURRENT_INTERNATIONAL","International News"],["CURRENT_AFRICAN","African News"],["CURRENT_POLITICS","Politics & Governance"],["CURRENT_BUSINESS","Business News"],["CURRENT_COMMUNITY","Community News"],["CURRENT_AFFAIRS","Current Affairs"],["CURRENT_CELEBRITY_NEWS","Celebrity News"],["CURRENT_ENTERTAINMENT_NEWS","Entertainment Industry News"]]) },
  gft_live: { label:"GFT Live", classes:new Map([["GFTLIVE_AUTHORISED_BROADCAST","Authorised broadcasts"],["GFTLIVE_EVENT_RECORDINGS","Live event recordings"],["GFTLIVE_SPORTS_BROADCASTS","Sports broadcasts"],["GFTLIVE_MUSIC_PERFORMANCES","Music performances"],["GFTLIVE_COMMUNITY_CULTURE","Community & cultural events"],["GFTLIVE_OTHER","Other GFT Live"]]) },
  gft_replay: { label:"GFT Replay", classes:new Map([["REPLAY_PROGRAMMES","Programmes"],["REPLAY_EVENT_REPLAYS","Event replays"],["REPLAY_SERIES_EPISODES","Series & episodes"],["REPLAY_DOCUMENTARIES","Documentaries"],["REPLAY_INTERVIEWS","Interviews"],["REPLAY_OTHER","Other GFT Replay"]]) },
  gft_podcasts: { label:"GFT Podcasts", classes:new Map([["PODCAST_CONVERSATIONS","Conversations"],["PODCAST_INTERVIEWS","Interviews"],["PODCAST_NEWS_CURRENT_AFFAIRS","News & current affairs"],["PODCAST_CULTURE_STORIES","Culture & storytelling"],["PODCAST_EDUCATION","Education"],["PODCAST_OTHER","Other podcast"]]) },
  gft_learning: { label:"GFT Learning", classes:new Map([["LEARNING_LESSONS_COURSES","Lessons & courses"],["LEARNING_TUTORIALS","Tutorials & demonstrations"],["LEARNING_CULTURE_HERITAGE","Culture & heritage"],["LEARNING_SKILLS_TRAINING","Skills & training"],["LEARNING_HEALTH_WELLBEING","Health & wellbeing"],["LEARNING_CHILDREN_FAMILY","Children & family learning"],["LEARNING_OTHER","Other GFT Learning"]]) }
};
const tvFacesByDepartment = { artist:Object.keys(tvFaces), music:Object.keys(tvFaces), film:Object.keys(tvFaces) };
const customTvClasses = new Set(Object.values(tvFaces).flatMap(face=>[...face.classes.keys()].filter(code=>code.endsWith('_OTHER'))));

const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0,max) : '';
const libraryClasses = {
  book: new Map([
    ['NOVEL','Novels & fiction'],['SHORT_STORY','Short stories'],['POETRY','Poetry'],['CHILDRENS_BOOK','Children’s & young adult books'],
    ['EDUCATION','Education & textbooks'],['ACADEMIC_RESEARCH','Research & academic'],['HISTORY_HERITAGE','History & heritage'],
    ['BIOGRAPHY_MEMOIR','Biography & memoir'],['ESSAY_ARTICLE','Essays & articles'],['DRAMA_SCRIPT','Plays & scripts'],
    ['COMICS_GRAPHIC','Comics & graphic novels'],['RELIGION_SPIRITUALITY','Religion & spirituality'],
    ['REFERENCE_GUIDE','Reference & practical guides'],['BUSINESS_FINANCE','Business & finance'],['HEALTH_WELLNESS','Health & wellness'],
    ['COOKBOOK_FOOD','Cookbooks & food'],['TRAVEL_GEOGRAPHY','Travel & geography'],['LANGUAGE_LEARNING','Language learning'],['OTHER_BOOK','Other book type']
  ]),
  audio: new Map([
    ['AFROBEATS','Afrobeats'],['AFROPOP','Afropop'],['GOSPEL','Gospel'],['HIP_HOP_RAP','Hip-hop & rap'],
    ['RNB_SOUL','R&B & soul'],['JAZZ','Jazz'],['AFRO_JAZZ','Afro-jazz'],['REGGAE_DANCEHALL','Reggae & dancehall'],['ZIMDANCEHALL','Zimdancehall'],
    ['SUNGURA','Sungura'],['MBIRA_TRADITIONAL','Mbira & traditional'],['CHIMURENGA','Chimurenga'],['AFRO_FUSION','Afro-fusion'],
    ['AMAPIANO','Amapiano'],['AFRO_HOUSE','Afro-house'],['HOUSE_ELECTRONIC','House & electronic'],['HIPLIFE_HIGHLIFE','Hiplife & highlife'],
    ['KWAITO','Kwaito'],['MASKANDI','Maskandi'],['RHUMBA_SOUKOUS','Rhumba & soukous'],['POP','Pop'],['ROCK','Rock'],
    ['CLASSICAL','Classical'],['BLUES','Blues'],['COUNTRY','Country'],['INSTRUMENTAL','Instrumental'],['SPOKEN_WORD','Spoken word'],['OTHER_MUSIC','Other music genre']
  ]),
  video: new Map([
    ['FILM','Film'],['DRAMA','Drama'],['COMEDY','Comedy'],['DOCUMENTARY','Documentary'],
    ['EDUCATIONAL_VIDEO','Educational video'],['MUSIC_VIDEO','Music video'],['ANIMATION','Animation'],
    ['SHORT_FILM','Short film'],['SERIES_EPISODE','Series & episodes'],['LIVE_PERFORMANCE','Live performance'],['SPORTS_VIDEO','Sports video'],['NEWS_INTERVIEW','News & interviews'],['TUTORIAL','Tutorials'],['OTHER_VIDEO','Other video category']
  ])
};

export function installSpotlightPublishing(app,{query,withTransaction,getMember,ensureProfiles,requireReviewer,upload,getCookie,sha256}) {
  let ready;
  const ensure = () => ready ??= withTransaction(async client => {
    await ensureProfiles();
    await client.query(`CREATE TABLE IF NOT EXISTS spotlight_publications (
      publication_id UUID PRIMARY KEY, owner_system_id TEXT NOT NULL, profile_id TEXT NOT NULL,
      project_type TEXT NOT NULL CHECK(project_type IN ('book','audio','film','drama','comedy','video')),
      destination TEXT NOT NULL CHECK(destination IN ('library','tv')), title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '', language TEXT NOT NULL DEFAULT '',
      publication_class TEXT NOT NULL DEFAULT '', publication_class_label TEXT NOT NULL DEFAULT '', tv_face TEXT NOT NULL DEFAULT '', tv_face_label TEXT NOT NULL DEFAULT '',
      release_type TEXT NOT NULL CHECK(release_type='free'), rights_confirmed BOOLEAN NOT NULL,
      credits JSONB NOT NULL DEFAULT '[]'::jsonb, profile_snapshot JSONB NOT NULL,
      file_name TEXT NOT NULL, media_type TEXT NOT NULL, media_bytes BYTEA NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','changes_required','approved','rejected','withdrawn')),
      reviewer_id TEXT, reviewer_note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      submitted_at TIMESTAMPTZ, reviewed_at TIMESTAMPTZ, published_at TIMESTAMPTZ, submitted_by_admin_id TEXT, submitted_by_admin_email TEXT,
      submission_source TEXT NOT NULL DEFAULT 'creator'
    );
    ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS publication_class TEXT NOT NULL DEFAULT '';
    ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS publication_class_label TEXT NOT NULL DEFAULT '';
    ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS tv_face TEXT NOT NULL DEFAULT '';
    ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS tv_face_label TEXT NOT NULL DEFAULT '';
    ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS submitted_by_admin_id TEXT;
    ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS submitted_by_admin_email TEXT;
    ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS submission_source TEXT NOT NULL DEFAULT 'creator';
    ALTER TABLE spotlight_publications ADD COLUMN IF NOT EXISTS published_by_office_appointment_id TEXT;
    UPDATE spotlight_publications SET tv_face='world_religion',tv_face_label='World Religious Channel' WHERE tv_face='world_culture';
    UPDATE spotlight_publications SET
      tv_face=CASE
        WHEN publication_class='SPORTS_VIDEO' THEN 'sports_world'
        WHEN publication_class='NEWS_INTERVIEW' THEN 'sports_news'
        WHEN publication_class IN ('MUSIC_VIDEO','LIVE_PERFORMANCE') THEN 'world_music'
        WHEN publication_class IN ('EDUCATIONAL_VIDEO','TUTORIAL') THEN 'world_religion'
        WHEN publication_class IN ('FILM','SHORT_FILM','ANIMATION','SERIES_EPISODE','DOCUMENTARY') THEN 'movie_world'
        WHEN publication_class IN ('DRAMA','COMEDY') THEN 'drama_lab'
        ELSE ''
      END,
      tv_face_label=CASE
        WHEN publication_class='SPORTS_VIDEO' THEN 'Guvaza Sports World'
        WHEN publication_class='NEWS_INTERVIEW' THEN 'World Sports News'
        WHEN publication_class IN ('MUSIC_VIDEO','LIVE_PERFORMANCE') THEN 'World Music Channel'
        WHEN publication_class IN ('EDUCATIONAL_VIDEO','TUTORIAL') THEN 'World Religious Channel'
        WHEN publication_class IN ('FILM','SHORT_FILM','ANIMATION','SERIES_EPISODE','DOCUMENTARY') THEN 'Movie World'
        WHEN publication_class IN ('DRAMA','COMEDY') THEN 'The Drama Lab'
        ELSE ''
      END
      WHERE destination='tv' AND tv_face='';
    CREATE TABLE IF NOT EXISTS gft_tv_channel_settings (
      channel TEXT PRIMARY KEY, display_name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      enabled BOOLEAN NOT NULL DEFAULT TRUE, featured BOOLEAN NOT NULL DEFAULT FALSE,
      access_tier TEXT NOT NULL DEFAULT 'free', subscription_plan_code TEXT,
      updated_by TEXT NOT NULL DEFAULT 'system', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE gft_tv_channel_settings ADD COLUMN IF NOT EXISTS access_tier TEXT NOT NULL DEFAULT 'free';
    ALTER TABLE gft_tv_channel_settings ADD COLUMN IF NOT EXISTS subscription_plan_code TEXT;
    INSERT INTO gft_tv_channel_settings(channel,display_name,updated_by) VALUES
      ('business_enterprise','Business & Enterprise TV','system'),
      ('lifestyle_living','Lifestyle & Living','system'),('technology_innovation','Technology & Innovation','system'),
      ('documentary_world','Documentary World','system'),('children_family','Children & Family TV','system'),
      ('agriculture_environment','Agriculture & Environment TV','system'),('wildlife_safari','Wildlife & Safari TV','system'),('travel_discovery','Travel & Discovery TV','system'),('health_wellness','Health & Wellness TV','system'),
      ('news_current_affairs','News & Current Affairs','system'),
      ('sports_world','Guvaza Sports World','system'),('sports_news','World Sports News','system'),
      ('world_music','World Music Channel','system'),('world_religion','World Religious Channel','system'),
      ('movie_world','Movie World','system'),('drama_lab','The Drama Lab','system'),('gft_live','GFT Live','system'),('gft_replay','GFT Replay','system'),('gft_podcasts','GFT Podcasts','system'),('gft_learning','GFT Learning','system')
      ON CONFLICT(channel) DO NOTHING;
    -- Entertainment World was retired; disable any legacy database row on upgrade.
    UPDATE gft_tv_channel_settings SET enabled=FALSE, updated_by='system', updated_at=NOW()
      WHERE channel='entertainment_world';
    CREATE INDEX IF NOT EXISTS spotlight_publications_owner_idx ON spotlight_publications(owner_system_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS spotlight_publications_catalog_idx ON spotlight_publications(destination,published_at DESC) WHERE status='approved';`);
  }).catch(error => { ready=undefined; throw error; });
  const member = async (req,res) => { const user=await getMember(req); if(!user)res.status(401).json({ok:false,error:'Sign in to Spotlight to manage your projects.'}); return user; };
  async function studioIdentity(req){const auth=String(req.get('authorization')||'');const token=auth.startsWith('Bearer ')?auth.slice(7):'';if(!/^[A-Za-z0-9_-]{43}$/.test(token))return null;return (await query(`SELECT owner_system_id,department FROM spotlight_studio_api_tokens WHERE token_hash=$1 AND expires_at>NOW()`,[createHash('sha256').update(token).digest('base64url')])).rows[0]||null;}
  app.get('/api/spotlight/publishing/profiles',async(req,res)=>{res.set('Cache-Control','no-store');const user=await studioIdentity(req);if(!user)return res.status(401).json({ok:false,error:'Open this workroom again from Spotlight.'});await ensureProfiles();const result=await query(`SELECT profile_id,department,display_name,headline,biography,details,status FROM spotlight_profiles WHERE owner_system_id=$1 AND department=$2 AND status IN ('draft','published') ORDER BY updated_at DESC`,[user.owner_system_id,user.department]);res.json({ok:true,profiles:result.rows});});
  app.get('/api/spotlight/publishing/hub/mine',async(req,res)=>{res.set('Cache-Control','no-store');try{const user=await getMember(req);if(!user)return res.status(401).json({ok:false,error:'Sign in to Spotlight to view your publishing hub.'});await ensure();const rows=await query(`SELECT publication_id,profile_id,project_type,destination,publication_class,publication_class_label,tv_face,tv_face_label,title,description,language,release_type,credits,status,reviewer_note,created_at,submitted_at,reviewed_at,published_at FROM spotlight_publications WHERE owner_system_id=$1 ORDER BY created_at DESC LIMIT 100`,[user.system_id]);res.json({ok:true,items:rows.rows});}catch(e){console.error('Spotlight publishing hub:',e.code||e.name);res.status(500).json({ok:false,error:'Unable to load your publishing hub.'});}});
  app.get('/api/spotlight/publishing/mine',async(req,res)=>{res.set('Cache-Control','no-store');try{const user=await studioIdentity(req);if(!user)return res.status(401).json({ok:false,error:'Open this workroom from your signed-in Spotlight dashboard.'});await ensure();const rows=await query(`SELECT publication_id,profile_id,project_type,destination,publication_class,publication_class_label,tv_face,tv_face_label,title,description,language,release_type,credits,status,reviewer_note,created_at,submitted_at,reviewed_at,published_at FROM spotlight_publications WHERE owner_system_id=$1 ORDER BY created_at DESC LIMIT 50`,[user.owner_system_id]);res.json({ok:true,items:rows.rows});}catch(e){console.error('Spotlight publication list:',e.code||e.name);res.status(500).json({ok:false,error:'Unable to load publication projects.'});}});
  app.post('/api/spotlight/publishing',upload.single('media'),async(req,res)=>{res.set('Cache-Control','no-store');try{
    const user=await studioIdentity(req);if(!user)return res.status(401).json({ok:false,error:'Open this workroom from your signed-in Spotlight dashboard.'});
    await ensure();
    const profileId=clean(req.body?.profileId,100),type=clean(req.body?.projectType,20),title=clean(req.body?.title,180),description=clean(req.body?.description,3000),language=clean(req.body?.language,80),publicationClass=clean(req.body?.publicationClass,40),customClassLabel=clean(req.body?.publicationClassLabel,80),tvFace=clean(req.body?.tvFace,32),destination=type==='audio'?clean(req.body?.destination,8):destinations[type],credits=JSON.parse(req.body?.credits||'[]');
    if(!kinds.has(type)||!title||!profileId||req.body?.releaseType!=='free'||req.body?.rightsConfirmed!=='true'||!Array.isArray(credits)||credits.length>30)return res.status(400).json({ok:false,error:'Choose a project type, title, free release, profile, credits and confirm publishing rights.'});
    if(destination==='tv')return res.status(403).json({ok:false,error:'GFT.GFT.TV releases can only be submitted through the protected Spotlight Publishing Desk. You can still submit books and music to the GFT Library.'});
    if(!req.file)return res.status(400).json({ok:false,error:'Choose the finished project file to upload.'});
    const classGroup=type==='book'?'book':type==='audio'?'audio':'video';
    if(type==='audio'&&!['library','tv'].includes(destination))return res.status(400).json({ok:false,error:'Choose GFT Library or GFT.TV Podcasts for this audio project.'});
    if(destination==='tv'&&type==='audio'&&tvFace!=='gft_podcasts')return res.status(400).json({ok:false,error:'Audio releases can be sent to the GFT Podcasts face only.'});
    if(destination==='tv'&&type!=='audio'&&!String(req.file.mimetype||'').startsWith('video/'))return res.status(400).json({ok:false,error:'GFT.TV video submissions must be a video file.'});
    if(classGroup==='book'&&req.file.mimetype!=='application/pdf')return res.status(400).json({ok:false,error:'Library book submissions must be a PDF.'});
    if(classGroup==='audio'&&!String(req.file.mimetype||'').startsWith('audio/'))return res.status(400).json({ok:false,error:'Audio submissions must be an audio file.'});
    const classMap=destination==='tv'?tvFaces[tvFace]?.classes:libraryClasses[classGroup];
    if(destination==='tv'&&(!tvFaces[tvFace]||!tvFacesByDepartment[user.department]?.includes(tvFace)))return res.status(400).json({ok:false,error:'Choose a GFT.TV face available to this Spotlight workroom.'});
    if(!classMap?.has(publicationClass))return res.status(400).json({ok:false,error:'Choose a classification belonging to the selected destination.'});
    const publicationClassLabel=['OTHER_BOOK','OTHER_MUSIC'].includes(publicationClass)||customTvClasses.has(publicationClass)?customClassLabel:classMap.get(publicationClass);
    const tvFaceLabel=destination==='tv'?tvFaces[tvFace].label:'';
    if(!publicationClassLabel)return res.status(400).json({ok:false,error:'Please describe the other publication class.'});
    const profile=(await query(`SELECT profile_id,department,display_name,headline,biography,details FROM spotlight_profiles WHERE profile_id=$1 AND owner_system_id=$2 AND department=$3 AND status IN ('draft','published')`,[profileId,user.owner_system_id,user.department])).rows[0];
    if(!profile)return res.status(404).json({ok:false,error:'Choose one of your saved profiles in this workroom.'});
    if(!destinations[type]||((user.department==='author'&&type!=='book')||(user.department==='music'&&!['audio','video'].includes(type))||(user.department==='artist'&&type!=='video')||(user.department==='film'&&!['film','drama','comedy','video'].includes(type))))return res.status(400).json({ok:false,error:'This project type does not belong in the selected workroom.'});
    const id=randomUUID();
    await query(`INSERT INTO spotlight_publications(publication_id,owner_system_id,profile_id,project_type,destination,publication_class,publication_class_label,tv_face,tv_face_label,title,description,language,release_type,rights_confirmed,credits,profile_snapshot,file_name,media_type,media_bytes,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'free',true,$13::jsonb,$14::jsonb,$15,$16,$17,'submitted')`,[id,user.owner_system_id,profileId,type,destination,publicationClass,publicationClassLabel,tvFace,tvFaceLabel,title,description,language,JSON.stringify(credits),JSON.stringify(profile),req.file.originalname.slice(0,180),req.file.mimetype,req.file.buffer]);
    res.status(201).json({ok:true,publicationId:id,status:'submitted',destination,tvFace:tvFaceLabel,publicationClass:publicationClassLabel});
  }catch(e){console.error('Spotlight publication submit:',e.code||e.name);res.status(400).json({ok:false,error:'Could not submit this project. Check the details and upload format.'});}});

  // Super Admin direct Library publishing: publish immediately, without creating a review submission.
  app.post('/api/spotlight/publishing/admin/library',requireReviewer,upload.single('media'),async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{
      await ensure();
      const profileId=clean(req.body?.profileId,100),type=clean(req.body?.projectType,10),publicationClass=clean(req.body?.publicationClass,40),customLabel=clean(req.body?.publicationClassLabel,100),title=clean(req.body?.title,180),description=clean(req.body?.description,3000),language=clean(req.body?.language,80);
      let credits;try{credits=JSON.parse(req.body?.credits||'[]')}catch{return res.status(400).json({ok:false,error:'Contributor credits could not be read.'})}
      if(!profileId||!title||!['book','audio'].includes(type)||!Array.isArray(credits)||credits.length>30||req.body?.rightsConfirmed!=='true')return res.status(400).json({ok:false,error:'Choose a published creator profile, publication type, title, credits and confirm publishing rights.'});
      if(!req.file)return res.status(400).json({ok:false,error:'Upload the finished book PDF or music audio file.'});
      const mime=String(req.file.mimetype||'').toLowerCase();
      if(type==='book'&&mime!=='application/pdf')return res.status(400).json({ok:false,error:'Books must be uploaded as PDF files.'});
      if(type==='audio'&&!['audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/wav','audio/x-wav','audio/wave'].includes(mime))return res.status(400).json({ok:false,error:'Music audio must be MP3, M4A or WAV.'});
      const selected=(await query(`SELECT profile_id,owner_system_id,department,display_name,headline,biography,details FROM spotlight_profiles WHERE profile_id=$1 AND status='published'`,[profileId])).rows[0];
      if(!selected)return res.status(400).json({ok:false,error:'Choose a currently published creator profile.'});
      const labels={BOOK_FICTION:'Fiction',BOOK_NONFICTION:'Non-fiction',BOOK_EDUCATION:'Education & Academic',BOOK_CHILDREN:'Children & Young Readers',BOOK_POETRY:'Poetry',BOOK_BIOGRAPHY:'Biography & Memoir',BOOK_RELIGION:'Faith & Spirituality',BOOK_BUSINESS:'Business & Professional',BOOK_OTHER:'Other Book Category',AUDIO_GOSPEL:'Gospel & Spiritual',AUDIO_TRADITIONAL:'African Traditional',AUDIO_AMAPIANO:'Amapiano & Afrobeat',AUDIO_SUNGURA:'Sungura & Chimurenga',AUDIO_POP:'Pop',AUDIO_HIPHOP:'Hip-Hop & Rap',AUDIO_RNB:'R&B & Soul',AUDIO_JAZZ:'Jazz & Blues',AUDIO_REGGAE:'Reggae & Dancehall',AUDIO_CLASSICAL:'Classical',AUDIO_OTHER:'Other Music Genre'};
      const expected=type==='book'?'BOOK_':'AUDIO_';if(!publicationClass.startsWith(expected)||!labels[publicationClass])return res.status(400).json({ok:false,error:'Choose a category matching the selected publication type.'});
      if(publicationClass.endsWith('_OTHER')&&!customLabel)return res.status(400).json({ok:false,error:'Describe the Other category.'});
      const id=randomUUID(),label=publicationClass.endsWith('_OTHER')?customLabel:labels[publicationClass];
      await query(`INSERT INTO spotlight_publications(publication_id,owner_system_id,profile_id,project_type,destination,publication_class,publication_class_label,tv_face,tv_face_label,title,description,language,release_type,rights_confirmed,credits,profile_snapshot,file_name,media_type,media_bytes,status,reviewer_id,reviewer_note,submitted_at,reviewed_at,published_at,submitted_by_admin_id,submitted_by_admin_email,submission_source) VALUES($1,$2,$3,$4,'library',$5,$6,'','',$7,$8,$9,'free',true,$10::jsonb,$11::jsonb,$12,$13,$14,'approved',$15,'Directly published by authorised Spotlight Super Admin.',NOW(),NOW(),NOW(),$15,$16,'super_admin_direct')`,[id,selected.owner_system_id,profileId,type,publicationClass,label,title,description,language,JSON.stringify(credits),JSON.stringify(selected),req.file.originalname.slice(0,180),mime,req.file.buffer,req.admin.admin_id,req.admin.email||'']);
      return res.status(201).json({ok:true,status:'approved',destination:'library',publicationId:id,message:'Published directly to the GFT Library catalogue.'});
    }catch(error){console.error('Super Admin direct Library publication:',error.code||error.name);return res.status(500).json({ok:false,error:'Unable to publish this work to GFT Library.'});}
  });
  app.get('/api/spotlight/publishing/admin/options',requireReviewer,async(_req,res)=>{res.set('Cache-Control','private, no-store');try{await ensure();const [profiles,availableFaces]=await Promise.all([query(`SELECT profile_id,department,display_name,headline FROM spotlight_profiles WHERE status='published' ORDER BY display_name,department`),query(`SELECT channel,display_name FROM gft_tv_channel_settings WHERE enabled=TRUE ORDER BY display_name`)]);const faces=Object.fromEntries(availableFaces.rows.filter(row=>tvFaces[row.channel]).map(row=>[row.channel,{label:row.display_name||tvFaces[row.channel].label,classes:[...tvFaces[row.channel].classes].map(([code,label])=>({code,label}))}]));return res.json({ok:true,profiles:profiles.rows,faces});}catch(error){console.error('Spotlight publishing options error:',error.code||error.name);return res.status(500).json({ok:false,error:'Unable to load published profiles and available GFT.TV faces. Please refresh and try again.'});}});
  app.post('/api/spotlight/publishing/admin',requireReviewer,upload.single('media'),async(req,res)=>{res.set('Cache-Control','private, no-store');try{
    await ensure();
    const profileId=clean(req.body?.profileId,100),type=clean(req.body?.projectType,10),tvFace=clean(req.body?.tvFace,32),publicationClass=clean(req.body?.publicationClass,40),customClassLabel=clean(req.body?.publicationClassLabel,80),title=clean(req.body?.title,180),description=clean(req.body?.description,3000),language=clean(req.body?.language,80);
    let credits;try{credits=JSON.parse(req.body?.credits||'[]')}catch{return res.status(400).json({ok:false,error:'Contributor credits could not be read.'})}
    if(!profileId||!title||!['video','audio'].includes(type)||!Array.isArray(credits)||credits.length>30||req.body?.rightsConfirmed!=='true')return res.status(400).json({ok:false,error:'Select a creator profile, title, credits and confirm publishing rights.'});
    if(!req.file)return res.status(400).json({ok:false,error:'Upload the approved-to-submit finished work file.'});
    const face=tvFaces[tvFace];if(!face)return res.status(400).json({ok:false,error:'Choose one of the GFT.TV service faces.'});
    if(type==='audio'&&tvFace!=='gft_podcasts')return res.status(400).json({ok:false,error:'Audio files can only be submitted to GFT Podcasts.'});
    const mediaType=String(req.file.mimetype||'').toLowerCase();
    if(type==='audio'&&!mediaType.startsWith('audio/'))return res.status(400).json({ok:false,error:'Choose an audio file for this podcast.'});
    if(type==='video'&&!mediaType.startsWith('video/'))return res.status(400).json({ok:false,error:'Choose a video file for this TV face.'});
    const classMap=face.classes;if(!classMap.has(publicationClass))return res.status(400).json({ok:false,error:'Choose a category belonging to the selected TV face.'});
    const publicationClassLabel=customTvClasses.has(publicationClass)?customClassLabel:classMap.get(publicationClass);
    if(!publicationClassLabel)return res.status(400).json({ok:false,error:'Describe the selected Other category.'});
    const profile=(await query(`SELECT profile_id,owner_system_id,department,display_name,headline,biography,details FROM spotlight_profiles WHERE profile_id=$1 AND status='published'`,[profileId])).rows[0];
    if(!profile)return res.status(404).json({ok:false,error:'Choose a published Spotlight creator profile.'});
    const profileSnapshot={profile_id:profile.profile_id,department:profile.department,display_name:profile.display_name,headline:profile.headline,biography:profile.biography,details:profile.details||{}};
    const id=randomUUID();
    await query(`INSERT INTO spotlight_publications(publication_id,owner_system_id,profile_id,project_type,destination,publication_class,publication_class_label,tv_face,tv_face_label,title,description,language,release_type,rights_confirmed,credits,profile_snapshot,file_name,media_type,media_bytes,status,reviewer_id,reviewer_note,submitted_at,reviewed_at,published_at,submitted_by_admin_id,submitted_by_admin_email,submission_source) VALUES($1,$2,$3,$4,'tv',$5,$6,$7,$8,$9,$10,$11,'free',true,$12::jsonb,$13::jsonb,$14,$15,$16,'approved',$17,'Directly published by authorised Spotlight Super Admin.',NOW(),NOW(),NOW(),$17,$18,'super_admin_direct')`,[id,profile.owner_system_id,profileId,type,publicationClass,publicationClassLabel,tvFace,face.label,title,description,language,JSON.stringify(credits),JSON.stringify(profileSnapshot),String(req.file.originalname||'release').slice(0,180),mediaType,req.file.buffer,req.admin?.admin_id||null,req.admin?.email||null]);
    res.status(201).json({ok:true,item:{publication_id:id,status:'approved',destination:'tv',tv_face:tvFace,tv_face_label:face.label,publication_class:publicationClass,publication_class_label:publicationClassLabel}});
  }catch(error){console.error('Spotlight admin direct TV publication:',error.code||error.name);res.status(500).json({ok:false,error:'Unable to publish this release to GFT.TV.'});}});
  app.get('/api/spotlight/publishing/review',requireLibraryFinalPublisher,async(req,res)=>{res.set('Cache-Control','no-store');const officeOnly=Boolean(req.libraryPublisher);res.set('X-Spotlight-Publishing-Role',officeOnly?'library_office':'spotlight_admin');await ensure();const rows=await query(`SELECT publication_id,owner_system_id,profile_id,project_type,destination,publication_class,publication_class_label,tv_face,tv_face_label,title,description,language,release_type,credits,profile_snapshot,file_name,media_type,status,created_at,submitted_at,reviewer_note,submission_source,submitted_by_admin_email FROM spotlight_publications WHERE status IN ('submitted','changes_required') AND ($1::boolean=FALSE OR (destination='library' AND project_type='book')) ORDER BY submitted_at`,[officeOnly]);res.json({ok:true,items:rows.rows});});
  app.get('/api/spotlight/publishing/review/:id/media',requireLibraryFinalPublisher,async(req,res)=>{await ensure();const row=(await query(`SELECT media_type,file_name,media_bytes FROM spotlight_publications WHERE publication_id=$1 AND status IN ('submitted','changes_required') AND ($2::boolean=FALSE OR (destination='library' AND project_type='book'))`,[req.params.id,Boolean(req.libraryPublisher)])).rows[0];if(!row)return res.sendStatus(404);const safeName=row.file_name.replace(/[\r\n"\\]/g,'_');res.set({'Cache-Control':'private, no-store','Content-Type':row.media_type,'Content-Disposition':'inline; filename="'+safeName+'"','X-Content-Type-Options':'nosniff'});res.send(row.media_bytes);});
  async function requireLibraryFinalPublisher(req,res,next){
    try{
      const token=getCookie(req,'gft_spotlight_author_office_session');
      if(token){
        const result=await query(`SELECT a.id,a.name,a.email,a.role_title,a.capabilities
          FROM spotlight_author_office_sessions s
          JOIN spotlight_author_office_invites a ON a.id=s.appointment_id
          WHERE s.token_hash=$1 AND s.expires_at>NOW()
            AND a.workroom_scope='AUTHOR_WORKROOM_01'
            AND a.office_key='publishing_qa' AND a.status='ACTIVE'
            AND a.password_hash IS NOT NULL`,[sha256(token)]);
        const appointment=result.rows[0];
        if(appointment && Array.isArray(appointment.capabilities) && appointment.capabilities.includes('library.publish.final')){
          req.admin={admin_id:appointment.id,name:appointment.name,email:appointment.email,role:'AUTHOR_PUBLISHING_QA',office_role:appointment.role_title};
          req.libraryPublisher={kind:'author_publishing_qa',appointmentId:appointment.id,roleTitle:appointment.role_title};
          return next();
        }
      }
      return requireReviewer(req,res,next);
    }catch(error){
      console.error('Library final publisher authorization:',error.code||error.name);
      return res.status(500).json({ok:false,error:'Unable to verify Library final publishing authority.'});
    }
  }
  app.post('/api/spotlight/publishing/:id/publish-library',requireLibraryFinalPublisher,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    await ensure();
    const checklist=req.body?.checklist;
    if(!checklist||checklist.contentReviewed!==true||checklist.pdfChecked!==true||checklist.rightsConfirmed!==true||checklist.metadataChecked!==true)
      return res.status(400).json({ok:false,error:'Complete all four final publishing checks before publishing this book.'});
    const result=await query(`UPDATE spotlight_publications
      SET status='approved',reviewer_id=$2,published_by_office_appointment_id=$3,reviewer_note='',reviewed_at=NOW(),published_at=NOW()
      WHERE publication_id=$1 AND destination='library' AND project_type='book'
        AND status IN ('submitted','changes_required')
      RETURNING publication_id,title,project_type,destination,status,published_at`,
      [req.params.id,req.libraryPublisher?null:req.admin.admin_id,req.libraryPublisher?.appointmentId||null]);
    if(!result.rowCount)return res.status(404).json({ok:false,error:'A pending GFT Library book was not found. It may already be published or may not be a book submission.'});
    return res.json({ok:true,item:result.rows[0],message:'Book published to the GFT Library catalogue.'});
  });
  app.post('/api/spotlight/publishing/:id/review',requireLibraryFinalPublisher,async(req,res)=>{res.set('Cache-Control','no-store');await ensure();const status=req.body?.decision,note=clean(req.body?.note,2000);if(!['approved','rejected','changes_required'].includes(status)||((status==='rejected'||status==='changes_required')&&note.length<8))return res.status(400).json({ok:false,error:'Choose an outcome and provide a clear note for rejections or requested changes.'});if(req.libraryPublisher&&status==='approved')return res.status(403).json({ok:false,error:'Use the final Library publishing checklist to publish a book.'});const result=await query(`UPDATE spotlight_publications SET status=$2,reviewer_id=$3,reviewer_note=$4,reviewed_at=NOW(),published_at=CASE WHEN $2='approved' THEN NOW() ELSE NULL END WHERE publication_id=$1 AND status IN ('submitted','changes_required') AND ($5::boolean=FALSE OR (destination='library' AND project_type='book')) RETURNING publication_id,status,destination,tv_face,tv_face_label,publication_class,publication_class_label`,[req.params.id,status,req.libraryPublisher?null:req.admin.admin_id,note,Boolean(req.libraryPublisher)]);if(!result.rowCount)return res.status(404).json({ok:false,error:'Pending publication not found.'});res.json({ok:true,item:result.rows[0]});});
  app.get('/api/spotlight/publishing/catalog',async(req,res)=>{
    res.set('Cache-Control','no-store').set('Content-Type','application/json; charset=utf-8');
    try {
      await ensure();
      const dest=req.query.destination==='tv'?'tv':'library';
      if(dest==='tv'){
        const face=clean(req.query.face,32);
        if(!tvFaces[face])return res.status(400).json({ok:false,error:'Choose one valid GFT.TV face.'});
        const rows=await query(`SELECT p.publication_id,p.project_type,p.publication_class,p.publication_class_label,p.tv_face,p.tv_face_label,p.title,p.description,p.language,p.credits,p.profile_snapshot,p.file_name,p.media_type,p.published_at,c.access_tier FROM spotlight_publications p JOIN gft_tv_channel_settings c ON c.channel=p.tv_face WHERE p.destination='tv' AND p.status='approved' AND p.tv_face=$1 AND c.enabled=TRUE ORDER BY p.published_at DESC LIMIT 100`,[face]);
        return res.json({ok:true,items:rows.rows.map(row=>({...row,accessTier:row.access_tier==='free'?'free':'premium',mediaUrl:'/api/spotlight/publishing/media/'+row.publication_id,profile:row.profile_snapshot}))});
      }
      const rows=await query(`SELECT publication_id,project_type,publication_class,publication_class_label,tv_face,tv_face_label,title,description,language,credits,profile_snapshot,file_name,media_type,published_at FROM spotlight_publications WHERE destination=$1 AND status='approved' ORDER BY published_at DESC LIMIT 100`,[dest]);
      return res.json({ok:true,items:rows.rows.map(row=>({...row,mediaUrl:'/api/spotlight/publishing/media/'+row.publication_id,profile:row.profile_snapshot}))});
    } catch(error) {
      console.error('Spotlight public catalogue error:',error?.code||error?.name||'unknown');
      return res.status(500).json({ok:false,error:'The approved publications catalogue is temporarily unavailable.'});
    }
  });
  app.get('/api/spotlight/publishing/media/:id',async(req,res)=>{
    await ensure();
    const row=(await query('SELECT destination,project_type,media_type,file_name,media_bytes,status,release_type FROM spotlight_publications WHERE publication_id=$1',[req.params.id])).rows[0];
    if(!row||row.status!=='approved'||row.release_type!=='free')return res.sendStatus(404);
    if(row.destination==='tv'){const channel=(await query(`SELECT c.access_tier FROM gft_tv_channel_settings c JOIN spotlight_publications p ON p.tv_face=c.channel WHERE p.publication_id=$1`,[req.params.id])).rows[0];if(!channel||channel.access_tier!=='free')return res.sendStatus(404);}
    const inline=(row.destination==='tv'&&req.query.play==='1')||(row.destination==='library'&&((row.project_type==='book'&&req.query.preview==='1')||(row.project_type==='audio'&&req.query.play==='1')));
    const media=Buffer.from(row.media_bytes);
    const safeName=row.file_name.replace(/[\r\n"\\]/g,'_');
    const headers={'Cache-Control':'public, max-age=300','Content-Type':row.media_type,'Content-Disposition':(inline?'inline':'attachment')+'; filename="'+safeName+'"','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes'};
    res.set(headers);
    const range=req.get('range');
    if(range){
      const match=/^bytes=(\d*)-(\d*)$/.exec(range);
      if(!match)return res.status(416).set('Content-Range','bytes */'+media.length).end();
      let start=match[1]?Number(match[1]):null;
      let end=match[2]?Number(match[2]):null;
      if(start===null){
        const suffix=end;
        if(!suffix||suffix<1)return res.status(416).set('Content-Range','bytes */'+media.length).end();
        start=Math.max(0,media.length-suffix);end=media.length-1;
      }else end=end===null?media.length-1:Math.min(end,media.length-1);
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=media.length||end<start)
        return res.status(416).set('Content-Range','bytes */'+media.length).end();
      const chunk=media.subarray(start,end+1);
      return res.status(206).set({'Content-Range':'bytes '+start+'-'+end+'/'+media.length,'Content-Length':String(chunk.length)}).send(chunk);
    }
    res.set('Content-Length',String(media.length));
    return res.send(media);
  });
  return ensure;
}
