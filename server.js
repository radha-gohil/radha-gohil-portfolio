
import express from "express";
import cors from "cors";
import nodemailer from "nodemailer";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json({ limit: "10kb" }));
app.use(express.static(path.join(__dirname, "dist")));

// Basic in-memory rate limit for the contact endpoint.
// For a multi-instance production deployment, use a shared store.
const contactRequests = new Map();
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 5;

function contactRateLimit(req, res, next) {
  const now = Date.now();
  const clientIp = req.ip || req.socket.remoteAddress || "unknown";
  const previous = contactRequests.get(clientIp);

  if (!previous || now - previous.windowStart > RATE_LIMIT_WINDOW_MS) {
    contactRequests.set(clientIp, { windowStart: now, count: 1 });
    return next();
  }

  if (previous.count >= RATE_LIMIT_MAX_REQUESTS) {
    return res.status(429).json({
      error: "Too many messages. Please try again later.",
    });
  }

  previous.count += 1;
  return next();
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Portfolio contact form
app.post("/api/contact", contactRateLimit, async (req, res) => {
  const name =
    typeof req.body?.name === "string" ? req.body.name.trim() : "";

  const email =
    typeof req.body?.email === "string" ? req.body.email.trim() : "";

  const message =
    typeof req.body?.message === "string"
      ? req.body.message.trim()
      : "";

  if (!name || !email || !message) {
    return res.status(400).json({
      error: "Please fill in all fields.",
    });
  }

  if (name.length < 2 || name.length > 100) {
    return res.status(400).json({
      error: "Name must be between 2 and 100 characters.",
    });
  }

  if (email.length > 254 || !isValidEmail(email)) {
    return res.status(400).json({
      error: "Please provide a valid email address.",
    });
  }

  if (message.length < 10 || message.length > 5000) {
    return res.status(400).json({
      error: "Message must be between 10 and 5,000 characters.",
    });
  }

  try {
    let transporter;
    let senderAddress;

    if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
      transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASS,
        },
      });

      senderAddress = process.env.EMAIL_USER;
    } else {
      // Ethereal is for local development/testing only.
      // It does not deliver messages to the real inbox.
      if (process.env.NODE_ENV === "production") {
        return res.status(503).json({
          error:
            "Contact email is not configured. Please use the email link instead.",
        });
      }

      const testAccount = await nodemailer.createTestAccount();

      transporter = nodemailer.createTransport({
        host: "smtp.ethereal.email",
        port: 587,
        secure: false,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      });

      senderAddress = testAccount.user;

      console.log("Using Ethereal SMTP for local testing.");
    }

    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safeMessage = escapeHtml(message).replace(/\r?\n/g, "<br>");

    const mailOptions = {
      from: `"Portfolio Contact Form" <${senderAddress}>`,
      to: "radhagohil999@gmail.com",
      replyTo: email,
      subject: `Portfolio Contact: Message from ${name}`,

      text: `Name: ${name}
Email: ${email}

Message:
${message}`,

      html: `
        <h3>New Message from Portfolio</h3>

        <p>
          <strong>Name:</strong> ${safeName}
        </p>

        <p>
          <strong>Email:</strong> ${safeEmail}
        </p>

        <p>
          <strong>Message:</strong>
        </p>

        <p style="white-space: pre-line; background-color: #f5f5f5; padding: 15px; border-radius: 5px;">
          ${safeMessage}
        </p>
      `,
    };

    const info = await transporter.sendMail(mailOptions);

    if (!(process.env.EMAIL_USER && process.env.EMAIL_PASS)) {
      const previewUrl = nodemailer.getTestMessageUrl(info);

      console.log(`[TEST INBOX] Preview email: ${previewUrl}`);

      return res.status(200).json({
        message:
          "Test message created. It was not delivered to your real inbox because production email credentials are not configured.",
        previewUrl,
        simulated: true,
      });
    }

    return res.status(200).json({
      message: "Your message has been sent successfully!",
    });
  } catch (error) {
    console.error("Contact email error:", error);

    return res.status(500).json({
      error: "Failed to send message. Please try again later.",
    });
  }
});

// Serve the React build for frontend routes in production.
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "dist", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
