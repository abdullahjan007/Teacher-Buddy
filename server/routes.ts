import type { Express } from "express";
import { type Server } from "http";
import { registerChatRoutes } from "./replit_integrations/chat";
import { setupAuth, registerAuthRoutes } from "./replit_integrations/auth";
import { storage } from "./storage";
import {
  insertCalendarEventSchema,
  feedbackGenerateSchema,
  insertLessonSchema,
  insertTaskSchema,
  insertClassSchema,
  insertTemplateSchema
} from "@shared/schema";
import OpenAI from "openai";
import { registerAuthRoutes as registerEmailAuthRoutes } from "./auth/routes";
import { registerStripeRoutes } from "./stripe/routes";
import { requireAuth, requireFeature, requireAdmin } from "./auth/middleware";
import { db } from "./db";
import { users } from "@shared/schema";
import { desc } from "drizzle-orm";

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Setup authentication (must be before other routes)
  await setupAuth(app);
  registerAuthRoutes(app);

  // Register email/password authentication routes
  registerEmailAuthRoutes(app);

  // Register Stripe subscription routes
  registerStripeRoutes(app);

  // Register AI chat routes (protected by search feature)
  registerChatRoutes(app);

  // Admin Routes
  app.get("/api/admin/users", requireAuth, requireAdmin, async (req, res) => {
    try {
      const allUsers = await db.query.users.findMany({
        orderBy: [desc(users.createdAt)],
      });

      // Remove passwords before sending
      const usersWithoutPasswords = allUsers.map(user => {
        const { password, ...rest } = user;
        return rest;
      });

      res.json(usersWithoutPasswords);
    } catch (error) {
      console.error("Admin fetch users error:", error);
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });

  // Calendar Events API - Protected by planner feature
  app.get("/api/events", requireAuth, requireFeature("planner"), async (req, res) => {
    try {
      const { startDate, endDate } = req.query;
      let events;
      if (startDate && endDate) {
        events = await storage.getCalendarEventsByDateRange(
          req.user!.id,
          startDate as string,
          endDate as string
        );
      } else {
        events = await storage.getCalendarEvents(req.user!.id);
      }
      res.json(events);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch events" });
    }
  });

  app.get("/api/events/:id", requireAuth, requireFeature("planner"), async (req, res) => {
    try {
      const event = await storage.getCalendarEvent(req.params.id);
      if (!event) {
        return res.status(404).json({ error: "Event not found" });
      }
      res.json(event);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch event" });
    }
  });

  app.post("/api/events", requireAuth, requireFeature("planner"), async (req, res) => {
    try {
      const parsed = insertCalendarEventSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors });
      }
      const event = await storage.createCalendarEvent({
        ...parsed.data,
        userId: req.user!.id
      });
      res.status(201).json(event);
    } catch (error) {
      res.status(500).json({ error: "Failed to create event" });
    }
  });

  app.patch("/api/events/:id", requireAuth, requireFeature("planner"), async (req, res) => {
    try {
      const event = await storage.updateCalendarEvent(req.params.id, req.body);
      if (!event) {
        return res.status(404).json({ error: "Event not found" });
      }
      res.json(event);
    } catch (error) {
      res.status(500).json({ error: "Failed to update event" });
    }
  });

  app.delete("/api/events/:id", requireAuth, requireFeature("planner"), async (req, res) => {
    try {
      const deleted = await storage.deleteCalendarEvent(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "Event not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Failed to delete event" });
    }
  });

  // Lessons API
  app.get("/api/lessons", requireAuth, async (req, res) => {
    try {
      const lessons = await storage.getLessons(req.user!.id);
      res.json(lessons);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch lessons" });
    }
  });

  app.post("/api/lessons", requireAuth, async (req, res) => {
    try {
      const parsed = insertLessonSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors });
      }
      const lesson = await storage.createLesson({ ...parsed.data, userId: req.user!.id });
      res.status(201).json(lesson);
    } catch (error) {
      res.status(500).json({ error: "Failed to create lesson" });
    }
  });

  app.put("/api/lessons/:id", requireAuth, async (req, res) => {
    try {
      const lesson = await storage.updateLesson(req.params.id, req.body);
      if (!lesson) return res.status(404).json({ error: "Lesson not found" });
      res.json(lesson);
    } catch (error) {
      res.status(500).json({ error: "Failed to update lesson" });
    }
  });

  app.delete("/api/lessons/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteLesson(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Lesson not found" });
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Failed to delete lesson" });
    }
  });

  // Tasks API
  app.get("/api/tasks", requireAuth, async (req, res) => {
    try {
      const tasks = await storage.getTasks(req.user!.id);
      res.json(tasks);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch tasks" });
    }
  });

  app.post("/api/tasks", requireAuth, async (req, res) => {
    try {
      const parsed = insertTaskSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors });
      }
      const task = await storage.createTask({ ...parsed.data, userId: req.user!.id });
      res.status(201).json(task);
    } catch (error) {
      res.status(500).json({ error: "Failed to create task" });
    }
  });

  app.patch("/api/tasks/:id", requireAuth, async (req, res) => {
    try {
      const task = await storage.updateTask(req.params.id, req.body);
      if (!task) return res.status(404).json({ error: "Task not found" });
      res.json(task);
    } catch (error) {
      res.status(500).json({ error: "Failed to update task" });
    }
  });

  app.delete("/api/tasks/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteTask(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Task not found" });
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Failed to delete task" });
    }
  });

  // Classes API
  app.get("/api/classes", requireAuth, async (req, res) => {
    try {
      const classes = await storage.getClasses(req.user!.id);
      res.json(classes);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch classes" });
    }
  });

  app.post("/api/classes", requireAuth, async (req, res) => {
    try {
      const parsed = insertClassSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors });
      }
      const classData = await storage.createClass({ ...parsed.data, userId: req.user!.id });
      res.status(201).json(classData);
    } catch (error) {
      res.status(500).json({ error: "Failed to create class" });
    }
  });

  // Templates API
  app.get("/api/templates", requireAuth, async (req, res) => {
    try {
      const templates = await storage.getTemplates(req.user!.id);
      res.json(templates);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch templates" });
    }
  });

  app.post("/api/templates", requireAuth, async (req, res) => {
    try {
      const parsed = insertTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors });
      }
      const template = await storage.createTemplate({ ...parsed.data, userId: req.user!.id });
      res.status(201).json(template);
    } catch (error) {
      res.status(500).json({ error: "Failed to create template" });
    }
  });

  // Students Grader - Feedback Generation API - Protected by grader feature
  app.post("/api/feedback/generate", requireAuth, requireFeature("grader"), async (req, res) => {
    try {
      const parsed = feedbackGenerateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors });
      }

      const { rubric, exampleWork, sampleFeedback, newStudentWork } = parsed.data;

      const openai = new OpenAI({
        apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
        baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
      });

      const systemPrompt = `You are a helpful teaching assistant that generates student feedback. 
Your task is to write feedback for new student work that matches the teacher's personal style and voice.

The teacher has provided:
1. Their grading rubric/criteria
2. An example of student work they've already graded  
3. The feedback they wrote for that example (THIS IS THEIR STYLE - match it closely)

When writing feedback for new student work:
- Match the teacher's tone, language, and level of detail exactly
- Use similar phrases and structure as their sample feedback
- Apply the same rubric criteria consistently
- Be constructive and encouraging in the same way the teacher is
- Keep approximately the same length as their sample feedback

Write ONLY the feedback text - no headers, labels, or meta-commentary.`;

      const userPrompt = `RUBRIC/GRADING CRITERIA:
${rubric}

EXAMPLE STUDENT WORK (already graded):
${exampleWork}

TEACHER'S FEEDBACK FOR EXAMPLE (match this style):
${sampleFeedback}

---

NEW STUDENT WORK TO GRADE:
${newStudentWork}

---

Write feedback for this new student work, matching the teacher's style exactly:`;

      const response = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature: 0.7,
        max_tokens: 1000,
      });

      const feedback = response.choices[0]?.message?.content || "Unable to generate feedback.";

      res.json({ feedback });
    } catch (error) {
      console.error("Feedback generation error:", error);
      res.status(500).json({ error: "Failed to generate feedback" });
    }
  });

  return httpServer;
}

