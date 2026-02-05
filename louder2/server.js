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
      secure: false,
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 24,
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

passport.serializeUser((user, done) => done(null, user.id));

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
  res.redirect("/login");
};

/* =========================
   PAGE ROUTES
========================= */
app.get("/", async (req, res) => {
  const events = await Event.find({ status: { $ne: "inactive" } }).sort({
    dateTime: 1,
  });

  res.render("home", { events, user: req.user || null });
});

app.get("/login", (req, res) => res.render("login"));

app.get("/dashboard", isAuth, async (req, res) => {
  const events = await Event.find().sort({ createdAt: -1 });
  res.render("dashboard", { user: req.user, events });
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
  (req, res) => res.redirect("/dashboard")
);

app.get("/logout", (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    res.redirect("/");
  });
});

/* =========================
   FIXED ROUTES (IMPORTANT)
========================= */

// ✅ GET TICKETS → save lead → redirect to original URL
app.post("/api/leads", async (req, res) => {
  try {
    const { email, consent, eventId } = req.body;
    if (!email || !consent || !eventId) return res.redirect("/");

    const event = await Event.findById(eventId);
    if (!event) return res.redirect("/");

    await Lead.create({
      email,
      consent: true,
      event: eventId,
    });

    // PDF requirement
    res.redirect(event.originalUrl);
  } catch (err) {
    console.error(err);
    res.redirect("/");
  }
});

// ✅ Import → update → redirect back to dashboard
app.post("/api/events/:id/import", isAuth, async (req, res) => {
  try {
    const event = await Event.findById(req.params.id);
    if (!event) return res.redirect("/dashboard");

    event.status = "imported";
    event.importedAt = new Date();
    event.importedBy = req.user.email;

    await event.save();

    res.redirect("/dashboard");
  } catch (err) {
    console.error(err);
    res.redirect("/dashboard");
  }
});

/* =========================
   SERVER START
========================= */
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  startScrapeJob();
});

