// ====================================================================
// 🔥 Advanced Ultimate Exam Bot V9.0 (Enterprise Architecture + DM Anti-Spam)
// ====================================================================

require("dotenv").config();
const fs = require("fs").promises;
const path = require("path");

const {
  Client,
  GatewayIntentBits,
  Partials,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require("discord.js");

// ==========================================
// 📁 FILES & CONSTANTS CONFIGURATION
// ==========================================
const EXAMS_FILE = path.join(__dirname, "exams.json");
const SYSTEM_LOGS_FILE = path.join(__dirname, "system_logs.txt");
const BACKUP_DIR = path.join(__dirname, "backups");
const TIMEOUT_DURATION = 15 * 60 * 1000; // 15 דקות לביטול אוטומטי
const CLEANUP_INTERVAL = 30 * 60 * 1000; // 30 דקות לניקוי אשפה מהזיכרון
const BACKUP_INTERVAL = 4 * 60 * 60 * 1000; // גיבוי אוטומטי כל 4 שעות

// 🛡️ ANTI-SPAM CONSTANTS
const DM_SPAM_COOLDOWN = 1500; // זמן מינימלי בין הודעות במילישניות (1.5 שניות)
const MAX_SPAM_STRIKES = 3; // מקסימום אזהרות לפני ביטול המבחן
const PUNISHMENT_COOLDOWN = 60 * 60 * 1000; // חסימה לשעה שלמה למי שמספים

// ==========================================
// 🔐 GLOBAL CONFIGURATION
// ==========================================
const ADMIN_IDS = ["1484576409832915000"]; 
const ACCEPT_ROLE_ID = "1484576409816006751";

let examOpen = true;
const activeExams = new Map();
const cooldown = new Map();
const examTimers = new Map();
const dmSpamTracker = new Map(); // מעקב ספאם ייעודי ל-DM

// ==========================================
// 📋 EXTENDED QUESTIONS ARRAY
// ==========================================
const QUESTIONS = [
  "מה השם המלא שלך?",
  "מה השם שלך בדיסקורד? (לדוגמה: yarin220211)",
  "בן כמה אתה?",
  "מה תעשה אם מישהו מספים בשרת? (חייב תשובה מלאה)",
  "מה תעשה אם מישהו מקלל? (תשובה מלאה)",
  "מה תעשה אם אתה רואה איש צוות מנצל גישות? (לפחות 30 תווים)",
  "כמה זמן ביום תהיה פעיל?",
  "למה אתה רוצה להיות חלק מהצוות?",
  "האם תסתדר עם הדרגה שלך ולא תבקש לעלות בדרגה?",
  "מה זה 🔫 RDM וסיבה?",
  "מה זה 🚗 VDM וסיבה?",
  "מה זה 🎭 Fail RP וסיבה?",
  "מה זה 🚙 NRPD (Non RP Driving) וסיבה?",
  "מה זה 🟢 Green Zone?",
  "מה זה 🧠 Meta Gaming (MG)?",
  "מה זה 💪 Power Gaming (PG)?",
  "מה זה 🎮 Power Play?",
  "מה זה 🔄 Force RP?",
  "מה זה 🚪 Combat Log (CL)?",
  "מה זה 🚓 Cop Baiting (CB)?",
  "מה זה ❤️ Value Of Life (VOL)?",
  "מה זה ⚖️ Valuing Other Life?",
  "מה זה 😨 Fear RP?",
  "מה זה 🔁 New Life Rule (NLR)?",
  "מה זה 🧨 Trigger?",
  "מה זה 🐞 Bug Abuse?",
  "מה זה 🚑 Medic In City (MIC)?",
  "מה זה 🎯 Hitman RP?",
  "מה זה 🧍 Stay In Scene (SIS)?",
  "מה זה 🚨 Breaking RP?",
  "מה זה 👮 Confirm To Officer (CTO)?"
];

// ==========================================
// 🪵 LOGGER SUBSYSTEM
// ==========================================
class Logger {
  static async write(level, message, error = null) {
    const timestamp = new Date().toISOString();
    let logMessage = `[${timestamp}] [${level.toUpperCase()}] ${message}\n`;
    if (error) {
      logMessage += `[STACK] ${error.stack || error}\n`;
    }
    
    console.log(`[${level.toUpperCase()}] ${message}`);
    try {
      await fs.appendFile(SYSTEM_LOGS_FILE, logMessage, "utf8");
    } catch (err) {
      console.error("❌ Critical Failure writing to log file:", err);
    }
  }

  static info(msg) { return this.write("info", msg); }
  static warn(msg) { return this.write("warn", msg); }
  static error(msg, err) { return this.write("error", msg, err); }
}

// ==========================================
// 🛡️ EXAM STATE MANAGEMENT CLASS
// ==========================================
class ExamManager {
  static async initialize() {
    try {
      await fs.mkdir(BACKUP_DIR, { recursive: true });
      await this.loadExams();
      this.startGlobalCleanupInterval();
      this.startBackupInterval();
    } catch (err) {
      await Logger.error("Failed to initialize ExamManager", err);
    }
  }

  static async saveExams() {
    try {
      const data = Array.from(activeExams.entries());
      await fs.writeFile(EXAMS_FILE, JSON.stringify(data, null, 2), "utf8");
      await Logger.info(`Saved ${activeExams.size} active exams to file system.`);
    } catch (err) {
      await Logger.error("Error saving active exams data file", err);
    }
  }

  static async loadExams() {
    try {
      try {
        await fs.access(EXAMS_FILE);
      } catch {
        await fs.writeFile(EXAMS_FILE, "[]", "utf8");
        return;
      }

      const raw = await fs.readFile(EXAMS_FILE, "utf8");
      if (!raw.trim()) return;

      const data = JSON.parse(raw);
      activeExams.clear();

      const now = Date.now();
      for (const [id, exam] of data) {
        const timePassed = now - (exam.startedAt || now);
        const timeLeft = TIMEOUT_DURATION - timePassed;

        if (timeLeft <= 0) {
          await Logger.info(`Exam for user ${id} expired while bot was offline. Purging.`);
          continue; 
        }

        activeExams.set(id, exam);
        this.startExamTimeout(id, timeLeft);
      }
      await Logger.info(`Successfully synchronized ${activeExams.size} active exams from persistent storage.`);
    } catch (err) {
      await Logger.error("Error loading active exams from database file", err);
    }
  }

  static async createBackup() {
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      const backupPath = path.join(BACKUP_DIR, `exams-backup-${timestamp}.json`);
      const data = Array.from(activeExams.entries());
      await fs.writeFile(backupPath, JSON.stringify(data, null, 2), "utf8");
      await Logger.info(`Automated backup database generated successfully at ${backupPath}`);
    } catch (err) {
      await Logger.error("Failed to create standard backup archive", err);
    }
  }

  static startExamTimeout(userId, customDuration = TIMEOUT_DURATION) {
    if (examTimers.has(userId)) {
      clearTimeout(examTimers.get(userId));
    }

    const timer = setTimeout(async () => {
      const exam = activeExams.get(userId);
      if (exam) {
        activeExams.delete(userId);
        examTimers.delete(userId);
        dmSpamTracker.delete(userId);
        await this.saveExams();

        try {
          const user = await client.users.fetch(userId);
          if (user) {
            const timeoutEmbed = new EmbedBuilder()
              .setTitle("⏱️ תום הזמן המוקצב")
              .setDescription("הבחינה שלך בוטלה אוטומטית מכיוון שלא נרשמה פעילות במשך 15 דקות. אתה מוזמן להתחיל מחדש כשתתפנה.")
              .setColor("#FF0000")
              .setTimestamp();
            await user.send({ embeds: [timeoutEmbed] });
            await Logger.info(`User ${user.tag} (${userId}) exam expired due to inactivity.`);
          }
        } catch (err) {
          await Logger.warn(`Failed to dispatch inactivity timeout private alert message to ${userId}`);
        }
      }
    }, customDuration);

    examTimers.set(userId, timer);
  }

  static clearExamTimeout(userId) {
    if (examTimers.has(userId)) {
      clearTimeout(examTimers.get(userId));
      examTimers.delete(userId);
    }
  }

  static startGlobalCleanupInterval() {
    setInterval(() => {
      let expiredCount = 0;
      const now = Date.now();
      cooldown.forEach((value, key) => {
        if (value.expiresAt && value.expiresAt < now) {
          cooldown.delete(key);
          expiredCount++;
        }
      });
      // ניקוי זיכרון ישן של עוקב הספאם
      dmSpamTracker.forEach((value, key) => {
        if (now - value.lastMessageTime > CLEANUP_INTERVAL) {
          dmSpamTracker.delete(key);
        }
      });

      if (expiredCount > 0) {
        Logger.info(`Garbage Collector: Cleared ${expiredCount} expired security cooldown identifiers.`);
      }
    }, CLEANUP_INTERVAL);
  }

  static startBackupInterval() {
    setInterval(async () => {
      await this.createBackup();
    }, BACKUP_INTERVAL);
  }
}

// ==========================================
// 🤖 CLIENT INITIALIZATION
// ==========================================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel, Partials.Message, Partials.User]
});

// ==========================================
// ⚙️ SLASH COMMANDS GENERATION DEFINITION
// ==========================================
const commands = [
  new SlashCommandBuilder()
    .setName("exam-setup")
    .setDescription("שולח את פאנל התחלת הבחינה לערוץ הנוכחי")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("exam-toggle")
    .setDescription("פתיחה או סגירה של מערכת הבחינות")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("accept")
    .setDescription("אישור קבלת מועמד באופן ידני")
    .addUserOption(o => o.setName("user").setDescription("המשתמש שברצונך לאשר").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),

  new SlashCommandBuilder()
    .setName("deny")
    .setDescription("דחיית מועמד באופן ידני")
    .addUserOption(o => o.setName("user").setDescription("המשתמש שברצונך לדחות").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),

  new SlashCommandBuilder()
    .setName("cancel-exam")
    .setDescription("ביטול בחינה פעילה של משתמש")
    .addUserOption(o => o.setName("user").setDescription("המשתמש שברצונך לבטל לו את המבחן").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName("exam-status")
    .setDescription("צפייה בסטטוס הנוכחי המקיף של מערכת המבחנים")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName("exam-forceclear")
    .setDescription("ניקוי מוחלט של כל הבחינות הפעילות במערכת")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("exam-backup")
    .setDescription("יצירת גיבוי ידני מיידי של מסד הנתונים")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
].map(c => c.toJSON());

// ==========================================
// 🚀 REGISTER APPLICATION SLASH COMMANDS
// ==========================================
async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(process.env.TOKEN);
  try {
    await Logger.info("Initiating deployment sequence for Application Slash Commands...");
    await rest.put(
      Routes.applicationGuildCommands(
        process.env.CLIENT_ID,
        process.env.GUILD_ID
      ),
      { body: commands }
    );
    await Logger.info("Successfully deployed all system application slash commands.");
  } catch (err) {
    await Logger.error("Failed to complete deployment sequence for application commands", err);
  }
}

// ==========================================
// 🟢 READY DISCORD EVENT GATEWAY
// ==========================================
client.once("ready", async () => {
  console.log(`=============================================`);
  console.log(`✅ Automated Corporate Client initialized as: ${client.user.tag}`);
  console.log(`=============================================`);
  await ExamManager.initialize();
  await registerCommands();
});

// ==========================================
// 🔥 INTERACTION ENGINE MODULE
// ==========================================
client.on("interactionCreate", async interaction => {
  try {
    const isAdmin = ADMIN_IDS.includes(interaction.user.id) || 
                    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);

    if (interaction.isChatInputCommand()) {
      const restrictedCmds = ["exam-setup", "exam-toggle", "accept", "deny", "cancel-exam", "exam-status", "exam-forceclear", "exam-backup"];
      if (!isAdmin && restrictedCmds.includes(interaction.commandName)) {
        return interaction.reply({ content: "❌ שגיאת אבטחה: אין לך הרשאות מתאימות לביצוע פקודה ניהולית זו.", ephemeral: true });
      }

      switch (interaction.commandName) {
        case "exam-setup": {
          const startBtn = new ButtonBuilder()
            .setCustomId("start_exam")
            .setLabel("📩 התחל בחינת צוות")
            .setStyle(ButtonStyle.Success)
            .setDisabled(!examOpen);

          const row = new ActionRowBuilder().addComponents(startBtn);
          const embed = new EmbedBuilder()
            .setTitle("📋 הגשת מועמדות לצוות השרת")
            .setDescription("ברוכים הבאים למערכת האוטומטית של בחינות הצוות.\n\nלחצו על הכפתור הירוק למטה כדי להתחיל את המבחן. השאלות יישלחו אליכם באופן ישיר ב-DM (הודעה פרטית).\n\n⚠️ **שים לב:** עליך לוודא שההודעות הפרטיות שלך פתוחות לקבלת הודעות מחברי השרת לפני הלחיצה!")
            .setColor("#00FF66")
            .setFooter({ text: "בהצלחה לכל המועמדים!", iconURL: interaction.guild.iconURL() })
            .setTimestamp();

          await interaction.channel.send({ embeds: [embed], components: [row] });
          return interaction.reply({ content: "✅ פאנל המבחנים החדש נפרס ונשלח בהצלחה לערוץ היעד.", ephemeral: true });
        }

        case "exam-toggle": {
          examOpen = !examOpen;
          const statusEmbed = new EmbedBuilder()
            .setTitle("⚙️ סטטוס מערכת המבחנים שונה")
            .setDescription(`מערכת המבחנים הכללית כעת: ${examOpen ? "🔓 **פתוחה לחלוטין להגשות חדשות**" : "🔒 **סגורה להגשות חדשות**"}`)
            .setColor(examOpen ? "#00FF00" : "#FF0000")
            .setTimestamp();

          await Logger.info(`System toggle changed. Open state: ${examOpen} by admin ${interaction.user.tag}`);
          return interaction.reply({ embeds: [statusEmbed] });
        }

        case "exam-status": {
          const statusEmbed = new EmbedBuilder()
            .setTitle("📊 נתוני מערכת מקיפים (Enterprise Metrics)")
            .addFields(
              { name: "מצב זמינות שרת", value: examOpen ? "🟢 פתוח להרשמה" : "🔴 חסום זמנית", inline: true },
              { name: "בחינות פעילות במערכת", value: `📝 ${activeExams.size} משתמשים`, inline: true },
              { name: "מגבלת שאלות נוכחית", value: `📋 ${QUESTIONS.length} שאלות`, inline: true }
            )
            .setColor("#5865F2")
            .setFooter({ text: "Enterprise Architecture Core Engine v8.5" })
            .setTimestamp();
          return interaction.reply({ embeds: [statusEmbed], ephemeral: true });
        }

        case "accept": {
          const targetUser = interaction.options.getUser("user");
          try {
            const member = await interaction.guild.members.fetch(targetUser.id);
            await member.roles.add(ACCEPT_ROLE_ID);
            
            const userSuccessEmbed = new EmbedBuilder()
              .setTitle("🎉 מזל טוב - התקבלת!")
              .setDescription(`התקבלת רשמית לצוות השרת **${interaction.guild.name}**!\nהדרגה המיועדת שלך עודכנה בשרת בהצלחה על ידי מנהל.`)
              .setColor("#00FF00")
              .setTimestamp();

            await targetUser.send({ embeds: [userSuccessEmbed] }).catch(() => {});
            await Logger.info(`Admin manual override: User ${targetUser.tag} accepted into the team.`);
            return interaction.reply({ content: `✅ המשתמש ${targetUser.tag} אושר בהצלחה בצורה ידנית והתפקיד הוענק.`, ephemeral: false });
          } catch (e) {
            return interaction.reply({ content: `❌ שגיאה קריטית: לא ניתן היה להחיל את התפקיד המבוקש. ודא כי המשתמש נמצא בשרת והבוט מעל התפקיד הנוכחי ברשימה.`, ephemeral: true });
          }
        }

        case "deny": {
          const targetUser = interaction.options.getUser("user");
          const modal = new ModalBuilder()
            .setCustomId(`deny_modal_${targetUser.id}`)
            .setTitle(`דחיית מועמד ידנית: ${targetUser.username}`);

          const reasonInput = new TextInputBuilder()
            .setCustomId("deny_reason")
            .setLabel("סיבת הדחייה הרשמית (תישלח בפרטי)")
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder("הקלד כאן את הנימוקים המפורטים לדחיית המועמד הנוכחי...")
            .setRequired(true)
            .setMinLength(5);

          modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
          await interaction.showModal(modal);
          return;
        }

        case "cancel-exam": {
          const targetUser = interaction.options.getUser("user");
          if (activeExams.has(targetUser.id)) {
            activeExams.delete(targetUser.id);
            ExamManager.clearExamTimeout(targetUser.id);
            dmSpamTracker.delete(targetUser.id);
            await ExamManager.saveExams();
            await Logger.info(`Admin interaction cancelled ongoing exam profile for user ${targetUser.id}`);
            return interaction.reply({ content: `🗑️ המבחן הפעיל של המשתמש ${targetUser.tag} בוטל בכפייה והוסר ממערכת הזיכרון.`, ephemeral: false });
          } else {
            return interaction.reply({ content: "❌ שגיאת מטמון: למשתמש שנבחר אין מבחן פעיל כרגע במערכת.", ephemeral: true });
          }
        }

        case "exam-forceclear": {
          const total = activeExams.size;
          for (const [userId] of activeExams.entries()) {
            ExamManager.clearExamTimeout(userId);
          }
          activeExams.clear();
          dmSpamTracker.clear();
          await ExamManager.saveExams();
          await Logger.warn(`ADMIN OVERRIDE: Purged entire active exam runtime memory storage map (${total} items cleared).`);
          return interaction.reply({ content: `🚨 בוצע ניקוי חירום מוחלט! ${total} בחינות פעילות נמחקו מהזיכרון ומקובץ השמירה.`, ephemeral: false });
        }

        case "exam-backup": {
          await ExamManager.createBackup();
          return interaction.reply({ content: "💾 גיבוי מלא של קובץ הבחינות נוצר והועבר לארכיון הגיבויים המקומי.", ephemeral: true });
        }
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId === "start_exam") {
        if (!examOpen) {
          return interaction.reply({ content: "🔒 המערכת סגורה זמנית לקבלת הגשות חדשות לפי הוראת הנהלה.", ephemeral: true });
        }

        const now = Date.now();
        if (cooldown.has(interaction.user.id)) {
          const cdData = cooldown.get(interaction.user.id);
          if (cdData.expiresAt > now) {
            return interaction.reply({ content: `⏳ הגנת ספאם פעילה! נא להמתין מספר שניות בין לחיצות חוזרות על מערכת הבוט.`, ephemeral: true });
          }
        }

        // בדיקה האם המשתמש תחת חסימת ספאם עונשית מה-DM
        if (dmSpamTracker.has(interaction.user.id)) {
          const spamData = dmSpamTracker.get(interaction.user.id);
          if (spamData.punishedUntil && spamData.punishedUntil > now) {
            const timeLeft = Math.ceil((spamData.punishedUntil - now) / 60000);
            return interaction.reply({ content: `🚫 אתה חסום זמנית מהמערכת עקב ספאם בפרטי הבוט. נותרו עוד ${timeLeft} דקות לחסימה.`, ephemeral: true });
          }
        }

        if (activeExams.has(interaction.user.id)) {
          return interaction.reply({ content: "⚠️ כבר קיים לך מבחן פעיל ומנוהל בפרטי (DM)! אנא חזור לחלונית ההודעות וענה על השאלות.", ephemeral: true });
        }

        cooldown.set(interaction.user.id, { expiresAt: now + 7000 });

        activeExams.set(interaction.user.id, {
          step: 0,
          answers: [],
          startedAt: now
        });

        await ExamManager.saveExams();
        ExamManager.startExamTimeout(interaction.user.id);

        try {
          const dmChannel = await interaction.user.createDM();
          const welcomeEmbed = new EmbedBuilder()
            .setTitle("📝 בחינת מועמדות לצוות - פרוטוקול התחלה")
            .setDescription(`שלום ${interaction.user.username},\nהמבחן הרשמי שלך החל כעת וכולל **${QUESTIONS.length} שאלות** מקיפות.\nעליך להשיב על השאלות על ידי שליחת הודעות טקסט רגילות בחלונית צ'אט זה בכל פעם שתוצג שאלה.\n\n⏱️ **שים לב:** לרשותך עד 15 דקות לכל שאלה לפני ניתוק סשן אוטומטי מהשרת!\n⛔ **אזהרת ספאם:** שליחת הודעות מהירות, ריקות או כפולות תגרום לפסילת המבחן וחסימה מיידית!`)
            .setColor("#5865F2")
            .setTimestamp();

          await dmChannel.send({ embeds: [welcomeEmbed] });

          const firstQuestionEmbed = new EmbedBuilder()
            .setTitle(`❓ שאלה 1 מתוך ${QUESTIONS.length}`)
            .setDescription(`**${QUESTIONS[0]}**`)
            .setColor("#FFCC00");

          await dmChannel.send({ embeds: [firstQuestionEmbed] });
          await Logger.info(`User ${interaction.user.tag} (${interaction.user.id}) instantiated a new examination workflow.`);
          return interaction.reply({ content: "📩 המבחן הופעל! שלחנו לך את השאלה הראשונה ישירות בפרטי (DM). בהצלחה רבה!", ephemeral: true });
        } catch (err) {
          activeExams.delete(interaction.user.id);
          ExamManager.clearExamTimeout(interaction.user.id);
          await ExamManager.saveExams();
          await Logger.warn(`Failed to open DM gateway stream for user ${interaction.user.tag}. Interaction abort initialized.`);
          return interaction.reply({ content: "❌ תקלה: לא הצלחנו לשלוח לך הודעה פרטית. אנא ודא שהאפשרות לקבלת הודעות פרטיות (DM) מחברי השרת פתוחה לחלוטין בהגדרות הפרטיות שלך ונסה שנית.", ephemeral: true });
        }
      }

      if (interaction.customId.startsWith("panel_accept_")) {
        if (!isAdmin) return interaction.reply({ content: "❌ אין לך הרשאה מתאימה לבצע אישור מועמד.", ephemeral: true });
        const userId = interaction.customId.replace("panel_accept_", "");
        
        try {
          const member = await interaction.guild.members.fetch(userId);
          await member.roles.add(ACCEPT_ROLE_ID);
          
          const successDm = new EmbedBuilder()
            .setTitle("🎉 ברכות, התקבלת לצוות השרת!")
            .setDescription(`הודעה רשמית: נבחנת על ידי הנהלת השרת **${interaction.guild.name}** ונמצאת מתאים לדרגת צוות!\nתפקידך עודכן כעת במערכות הדיסקורד.`)
            .setColor("#00FF00")
            .setTimestamp();
          
          await member.send({ embeds: [successDm] }).catch(() => {});
          
          const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0])
            .setColor("#00FF00")
            .setTitle(`${interaction.message.embeds[0].title} - ✅ אושר סופית על ידי הנהלה`);
          
          await interaction.update({ embeds: [updatedEmbed], components: [] });
          await Logger.info(`Candidate ${userId} accepted via Review Logs Channel Panel by ${interaction.user.tag}`);
        } catch (e) {
          return interaction.reply({ content: "❌ שגיאת סנכרון: לא ניתן היה לאשר את המועמד הנוכחי. ייתכן שהוא עזב את השרת או שתפקיד הבוט נמוך מדי.", ephemeral: true });
        }
      }

      if (interaction.customId.startsWith("panel_deny_")) {
        if (!isAdmin) return interaction.reply({ content: "❌ אין לך הרשאה מתאימה לבצע דחיית מועמד.", ephemeral: true });
        const userId = interaction.customId.replace("panel_deny_", "");

        const modal = new ModalBuilder()
          .setCustomId(`panel_deny_modal_${userId}`)
          .setTitle("הזנת נימוקי סיבת דחיית המועמד");

        const reasonInput = new TextInputBuilder()
          .setCustomId("panel_deny_reason")
          .setLabel("מה סיבת הדחייה המקצועית?")
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setPlaceholder("פרט כאן מדוע המועמד אינו מתאים על מנת שההודעה תישלח אליו באופן אוטומטי...");

        modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
        await interaction.showModal(modal);
      }
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId.startsWith("deny_modal_")) {
        const userId = interaction.customId.replace("deny_modal_", "");
        const reason = interaction.fields.getTextInputValue("deny_reason");
        
        try {
          const user = await client.users.fetch(userId);
          const denyEmbed = new EmbedBuilder()
            .setTitle("❌ תשובה רשמית לגבי מועמדותך")
            .setDescription(`שלום, לאחר שקלול תשובותיך הוחלט שלא לקבל אותך לשורות הצוות כרגע.\n\n**📝 סיבת הדחייה הרשמית שהוזנה:**\n${reason}`)
            .setColor("#FF0000")
            .setTimestamp();

          await user.send({ embeds: [denyEmbed] }).catch(() => {});
          await Logger.info(`Candidate ${user.tag} manually denied by admin ${interaction.user.tag}. Reason: ${reason}`);
          return interaction.reply({ content: `❌ המשתמש ${user.tag} נדחה ומערכת ה-DM שלחה לו את סיבת הדחייה המפורטת.`, ephemeral: false });
        } catch (e) {
          return interaction.reply({ content: "❌ תקלה: סיבת הדחייה נרשמה אך לא ניתן היה לשלוח הודעה פרטית למשתמש קצה זה.", ephemeral: true });
        }
      }

      if (interaction.customId.startsWith("panel_deny_modal_")) {
        const userId = interaction.customId.replace("panel_deny_modal_", "");
        const reason = interaction.fields.getTextInputValue("panel_deny_reason");

        try {
          const user = await client.users.fetch(userId);
          const denyEmbed = new EmbedBuilder()
            .setTitle("❌ עדכון מערכת: סטטוס הגשת מועמדות")
            .setDescription(`שלום, המבחן שהגשת נבדק על ידי צוות הניהול הגבוה והוחלט שלא לקבל אותך בגלל הסיבה הבאה:\n\n**📝 סיבת הדחייה:**\n${reason}`)
            .setColor("#FF0000")
            .setTimestamp();

          await user.send({ embeds: [denyEmbed] }).catch(() => {});

          const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0])
            .setColor("#FF0000")
            .setTitle(`${interaction.message.embeds[0].title} - ❌ נדחה סופית`)
            .addFields({ name: "🚫 נימוק דחיית הבוחן", value: reason, inline: false });

          await interaction.update({ embeds: [updatedEmbed], components: [] });
          await Logger.info(`Candidate ${user.id} denied via log panel interface workflow by ${interaction.user.tag}`);
        } catch (e) {
          await Logger.error("Critical failure during interaction modal review rejection payload layout handling", e);
          return interaction.reply({ content: "❌ שגיאה: כשל בעיבוד הנתונים של הדחייה במערכת המרכזית.", ephemeral: true });
        }
      }
    }

  } catch (err) {
    Logger.error("General Failure Intercepted inside Interaction Processing Module Architecture", err);
  }
});

// ==========================================
// 💬 DIRECT MESSAGES PROCESSING MODULE (DM STREAM + ANTI-SPAM CORE)
// ==========================================
client.on("messageCreate", async message => {
  try {
    if (message.author.bot || message.guild) return;

    const exam = activeExams.get(message.author.id);
    if (!exam) return;

    const now = Date.now();
    
    // 🛡️ חלק א': מנגנון זיהוי ספאם אקטיבי בפרטי
    if (!dmSpamTracker.has(message.author.id)) {
      dmSpamTracker.set(message.author.id, {
        lastMessageTime: now,
        strikes: 0,
        lastContent: message.content.trim(),
        punishedUntil: 0
      });
    } else {
      const spamCheck = dmSpamTracker.get(message.author.id);
      const timeDiff = now - spamCheck.lastMessageTime;
      const isDuplicate = spamCheck.lastContent === message.content.trim();

      // עדכון זמן והודעה אחרונה
      spamCheck.lastMessageTime = now;
      spamCheck.lastContent = message.content.trim();

      // אם שלח מהר מדי או שלח הודעה משוכפלת זהה לחלוטין
      if (timeDiff < DM_SPAM_COOLDOWN || isDuplicate) {
        spamCheck.strikes++;
        
        // אם עבר את כמות האזהרות המותרת - פוסלים ומענישים
        if (spamCheck.strikes >= MAX_SPAM_STRIKES) {
          activeExams.delete(message.author.id);
          ExamManager.clearExamTimeout(message.author.id);
          spamCheck.punishedUntil = now + PUNISHMENT_COOLDOWN; // חסימה לשעה
          await ExamManager.saveExams();

          const kickedEmbed = new EmbedBuilder()
            .setTitle("🚨 המבחן שלך בוטל ונפסל!")
            .setDescription(`מערכת הגנת הספאם זיהתה הפצצת הודעות או ספאם חזרתי בצ'אט.\nהמבחן הנוכחי שלך נמחק לחלוטין מהמערכת והגישה שלך נחסמה זמנית לשעה הקרובה. אנא קרא את ההנחיות ושמור על חוקי השרת!`)
            .setColor("#FF0000")
            .setTimestamp();

          await Logger.warn(`User ${message.author.tag} (${message.author.id}) was terminated from exam due to DM spamming.`);
          return message.channel.send({ embeds: [kickedEmbed] });
        }

        // שליחת אזהרה זמנית למשתמש
        const remainingStrikes = MAX_SPAM_STRIKES - spamCheck.strikes;
        const warningSpamEmbed = new EmbedBuilder()
          .setColor("#FF3300")
          .setTitle("⚠️ אזהרת הגנת ספאם!")
          .setDescription(`נא לא להספים או לשלוח הודעות כפולות במערכת!\nהודעתך הנוכחית לא נקלטה. נשארו לך עוד **${remainingStrikes} אזהרות** לפני פסילת המבחן לחלוטין.`);
        
        return message.channel.send({ embeds: [warningSpamEmbed] });
      } else {
        // אם הכל תקין והזמן הגיוני, מורידים את הסטרייקים לאט לאט כדי למנוע טעויות
        if (spamCheck.strikes > 0) spamCheck.strikes = Math.max(0, spamCheck.strikes - 0.5);
      }
    }

    // רענון טיימר הביטול הכללי (15 דקות ללא מענה)
    ExamManager.startExamTimeout(message.author.id);

    // בדיקת אימות מורחבת לשאלה מספר 6 (מניעת ניצול גישות) - אורך תווים מינימלי
    if (exam.step === 5 && message.content.length < 30) {
      const warningEmbed = new EmbedBuilder()
        .setColor("#FFCC00")
        .setDescription("⚠️ **התשובה קצרה מדי ולא מפורטת!** שאלה מורכבת זו דורשת פירוט הגיוני של לפחות 30 תווים. אנא נסה לנסח מחדש בצורה מקצועית ומורחבת.");
      return message.channel.send({ embeds: [warningEmbed] });
    }

    // סינון שומר סף בסיסי מפני תשובות ריקות
    if (message.content.trim().length === 0) {
      return message.channel.send({ content: "⚠️ לא ניתן לשלוח הודעה ריקה. אנא הקלד תשובה עניינית לשאלה המוצגת למעלה." });
    }

    exam.answers.push(message.content);
    exam.step++;
    await ExamManager.saveExams();

    if (exam.step < QUESTIONS.length) {
      const nextQuestionEmbed = new EmbedBuilder()
        .setTitle(`❓ שאלה ${exam.step + 1} מתוך ${QUESTIONS.length}`)
        .setDescription(`**${QUESTIONS[exam.step]}**`)
        .setColor("#FFCC00");

      return message.channel.send({ embeds: [nextQuestionEmbed] });
    }

    // סיום הבחינה בהצלחה - ניקוי וסגירת סשן
    ExamManager.clearExamTimeout(message.author.id);
    
    const endEmbed = new EmbedBuilder()
      .setTitle("✅ המבחן הסתיים והועבר לבדיקה!")
      .setDescription("תשובותיך נקלטו במערכת המרכזית ונשלחו לערוץ הבדיקה הפרטי של צוות ההנהלה העליון.\nתשובה רשמית תישלח אליך בהקדם האפשרי כאן בפרטי. תודה על סבלנותך ומילוי השאלון!")
      .setColor("#00FF00")
      .setTimestamp();

    await message.channel.send({ embeds: [endEmbed] });

    await sendLogs(message.author, exam.answers);

    activeExams.delete(message.author.id);
    dmSpamTracker.delete(message.author.id); // מנקה את המעקב בסיום תקין
    await ExamManager.saveExams();
    await Logger.info(`User ${message.author.tag} completed all examination requirements successfully. Dispatched logs.`);

  } catch (err) {
    Logger.error("Critical Runtime Failure inside DM Response Collection pipeline stream", err);
  }
});

// ==========================================
// 📊 ADAPTIVE LOG DISPATCHER SYSTEM (CHUNKING)
// ==========================================
async function sendLogs(user, answers) {
  try {
    const logChannelId = process.env.LOG_CHANNEL_ID;
    if (!logChannelId) {
      await Logger.error("Configuration Missing: LOG_CHANNEL_ID parameter was not declared inside .env environment blueprint.");
      return;
    }

    const channel = await client.channels.fetch(logChannelId);
    if (!channel) {
      await Logger.error(`Target database log channel ID ${logChannelId} could not be successfully resolved via global client pipeline cache.`);
      return;
    }

    const embedFields = [];
    for (let i = 0; i < QUESTIONS.length; i++) {
      let qText = QUESTIONS[i];
      let aText = answers[i] || "לא סופקה תשובה על ידי המועמד";

      if (aText.length > 1000) {
        aText = aText.substring(0, 995) + "... [הודעה קוצרה]";
      }

      embedFields.push({
        name: `❓ Q${i + 1}: ${qText}`,
        value: `\`\`\`\n${aText}\n\`\`\``,
        inline: false
      });
    }

    const acceptBtn = new ButtonBuilder()
      .setCustomId(`panel_accept_${user.id}`)
      .setLabel("אישור מועמד ✅")
      .setStyle(ButtonStyle.Success);

    const denyBtn = new ButtonBuilder()
      .setCustomId(`panel_deny_${user.id}`)
      .setLabel("דחיית מועמד ❌")
      .setStyle(ButtonStyle.Danger);

    const row = new ActionRowBuilder().addComponents(acceptBtn, denyBtn);

    const midPoint = Math.ceil(embedFields.length / 2);
    const fieldsPart1 = embedFields.slice(0, midPoint);
    const fieldsPart2 = embedFields.slice(midPoint);

    const embed1 = new EmbedBuilder()
      .setTitle(`📊 טופס מבחן חדש הוגש במערכת - ${user.tag}`)
      .setDescription(`**פרטי מועמד:** <@${user.id}> (${user.id})\n\nלהלן **חלק א'** של קובץ התשובות שנקלטו:`)
      .setColor("#5865F2")
      .addFields(fieldsPart1)
      .setThumbnail(user.displayAvatarURL({ dynamic: true }) || null)
      .setTimestamp();

    const embed2 = new EmbedBuilder()
      .setDescription(`להלן **חלק ב'** של קובץ התשובות שנקלטו במערכת המתוזמנת:`)
      .setColor("#5865F2")
      .addFields(fieldsPart2)
      .setFooter({ text: "Enterprise Review System Architecture", iconURL: client.user.displayAvatarURL() });

    await channel.send({
      content: `🔔 **התקבלה הגשת מועמדות חדשה!** המועמד: <@${user.id}> ממתין לבדיקה של מנהל מערכת.`,
      embeds: [embed1, embed2],
      components: [row]
    });

  } catch (err) {
    await Logger.error("Failed executing structural embed compilation dispatcher inside sendLogs framework logic", err);
  }
}

// ==========================================
// 🛑 NODE.JS ROBUST PRODUCTION SAFETY GUARDS
// ==========================================
process.on("unhandledRejection", async (reason, promise) => {
  await Logger.error("Anti-Crash Guard Active: Detected Unhandled Rejection in execution context stream", reason);
});

process.on("uncaughtException", async (err, origin) => {
  await Logger.error(`Anti-Crash Guard Active: Critical Uncaught Exception caught at origin: ${origin}`, err);
});

// ==========================================
// 🏁 RUNTIME APPLICATION INITIALIZER ENTRYPOINT
// ==========================================
if (!process.env.TOKEN || !process.env.CLIENT_ID || !process.env.GUILD_ID || !process.env.LOG_CHANNEL_ID) {
  console.error("❌ Critical Application Error: Environment configuration blueprint file missing mandatory arguments inside .env layout setup.");
  process.exit(1);
}

client.login(process.env.TOKEN);