import cron from "node-cron";
import scrapeSydneyEvents from "./scraper.js";

const startScrapeJob = () => {
  console.log("🕷️ Initial scrape started...");
  scrapeSydneyEvents();

  // every 6 hours
  cron.schedule("0 */6 * * *", async () => {
    console.log("⏰ Scheduled scrape running...");
    await scrapeSydneyEvents();
  });
};

export default startScrapeJob;
