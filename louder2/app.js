import express from "express";
import mongoose from "mongoose";
import dotenv from "dotenv";
import session from "express-session";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import cors from "cors";

// models
import User from "./models/User.js";
import Event from "./models/Event.js";
import Lead from "./models/Lead.js";

// scraper cron
import startScrapeJob from "./scrape.job.js";

dotenv.config();

/* =========================
   DATABASE
========================= */
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("✅ MongoDB connected"))
  .catch((err) => {
    console.error("❌ MongoDB error:", err.message);
    process.exit(1);
  });

/* =========================
   EXPRESS APP
========================= */
const app = express();

app.set("view engine", "ejs");

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static("public"));

app.use(
  cors({
    origin: "http://localhost:5000",
    credentials: true,
  })
);

/* =========================
   SESSION
========================= */
app.use(
  session({
    name: "connect.sid",
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: false, // set true in production (https)
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 24, // 1 day
    },
  })
);

/* =========================
   PASSPORT GOOGLE OAUTH
========================= */
passport.use(
  new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: process.env.GOOGLE_CALLBACK_URL,
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        let user = await User.findOne({ googleId: profile.id });

        if (!user) {
          user = await User.create({
            googleId: profile.id,
            name: profile.displayName,
            email: profile.emails[0].value,
            avatar: profile.photos[0].value,
          });
        }

        return done(null, user);
      } catch (err) {
        return done(err, null);
      }
    }
  )
);

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const user = await User.findById(id);
    done(null, user);
  } catch (err) {
    done(err, null);
  }
});

app.use(passport.initialize());
app.use(passport.session());

/* =========================
   AUTH MIDDLEWARE
========================= */
const isAuth = (req, res, next) => {
  if (req.isAuthenticated()) return next();
  return res.redirect("/login");
};

/* =========================
   PAGE ROUTES (EJS)
========================= */

// home – public events
app.get("/", async (req, res) => {
  const events = await Event.find({
    status: { $ne: "inactive" },
  }).sort({ dateTime: 1 });

  res.render("home", {
    events,
    user: req.user || null,
  });
});

// login page
app.get("/login", (req, res) => {
  res.render("login");
});

// dashboard – protected
app.get("/dashboard", isAuth, async (req, res) => {
  const events = await Event.find().sort({ createdAt: -1 });

  res.render("dashboard", {
    user: req.user,
    events,
  });
});

/* =========================
   AUTH ROUTES
========================= */
app.get(
  "/auth/google",
  passport.authenticate("google", { scope: ["profile", "email"] })
);

app.get(
  "/auth/google/callback",
  passport.authenticate("google", { failureRedirect: "/login" }),
  (req, res) => {
    res.redirect("/dashboard");
  }
);

app.get("/logout", (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    res.redirect("/");
  });
});

/* =========================
   API ROUTES
========================= */

// create lead
app.post("/api/leads", async (req, res) => {
  try {
    const { email, consent, eventId } = req.body;

    if (!email || !consent || !eventId) {
      return res.status(400).json({ message: "Missing fields" });
    }

    const lead = await Lead.create({
      email,
      consent,
      event: eventId,
    });

    res.status(201).json({ message: "Lead saved", lead });
  } catch (err) {
    res.status(500).json({ message: "Failed to save lead" });
  }
});

// dashboard filters
app.get("/api/events/dashboard", isAuth, async (req, res) => {
  const { city, keyword, startDate, endDate } = req.query;
  let query = {};

  if (city) query.city = city;

  if (keyword) {
    query.$or = [
      { title: { $regex: keyword, $options: "i" } },
      { venue: { $regex: keyword, $options: "i" } },
      { description: { $regex: keyword, $options: "i" } },
    ];
  }

  if (startDate || endDate) {
    query.dateTime = {};
    if (startDate) query.dateTime.$gte = new Date(startDate);
    if (endDate) query.dateTime.$lte = new Date(endDate);
  }

  const events = await Event.find(query).sort({ createdAt: -1 });
  res.json(events);
});

// import event
app.post("/api/events/:id/import", isAuth, async (req, res) => {
  const event = await Event.findById(req.params.id);

  if (!event) return res.status(404).json({ message: "Event not found" });

  event.status = "imported";
  event.importedAt = new Date();
  event.importedBy = req.user.email;
  event.importNotes = req.body.importNotes || "";

  await event.save();

  res.json({ message: "Imported", event });
});

/* =========================
   SERVER START
========================= */
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  startScrapeJob();
});
