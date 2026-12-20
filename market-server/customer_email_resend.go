package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type marketEmailContent struct {
	subject, heading, description, action, link, note string
	details                                           [][2]string
}

func marketEmail(message customerMail, origin *url.URL) (marketEmailContent, error) {
	site := ""
	if origin != nil {
		site = strings.TrimRight(origin.String(), "/")
	}
	switch message.Kind {
	case "":
		if message.ResetURL == "" {
			return marketEmailContent{}, errors.New("missing password reset link")
		}
		return marketEmailContent{
			subject: "Reset your Market Walk password", heading: "Reset your password",
			description: "Choose a new password. This link expires in 30 minutes and can be used once.",
			action:      "Reset my password", link: message.ResetURL,
			note: "If you didn’t request a password reset, you can ignore this email.",
		}, nil
	case "welcome":
		content := marketEmailContent{
			subject: "Welcome to The Market Walk", heading: "Welcome to The Market Walk",
			description: "Your account is ready. Sign in to view your orders and manage your account.",
			action:      "Go to my account",
		}
		if site != "" {
			content.link = site + "/profile"
		}
		return content, nil
	case "order":
		payment := "Pay at the billing counter."
		switch message.PaymentMethod {
		case "counter":
		case "cod":
			payment = "Pay on delivery."
		default:
			return marketEmailContent{}, errors.New("invalid order payment method")
		}
		if message.OrderNumber == "" || message.OrderTotal == "" {
			return marketEmailContent{}, errors.New("missing order confirmation details")
		}
		content := marketEmailContent{
			subject: "Market Walk order confirmed · " + message.OrderNumber, heading: "Your order is confirmed",
			description: "Thanks for shopping with The Market Walk. Sign in to see your receipt and order details.",
			action:      "View my orders",
			details:     [][2]string{{"Order number", message.OrderNumber}, {"Total", message.OrderTotal}, {"Payment", payment}},
		}
		if site != "" {
			content.link = site + "/orders"
		}
		return content, nil
	case "order_status":
		heading := map[string]string{"paid": "Payment received", "ready": "Ready for pickup", "collected": "Order collected",
			"out_for_delivery": "Out for delivery", "delivered": "Order delivered", "cancelled": "Order cancelled"}[message.Status]
		if heading == "" || message.OrderNumber == "" {
			return marketEmailContent{}, errors.New("missing order status")
		}
		return marketEmailContent{subject: heading + " · " + message.OrderNumber, heading: heading,
			description: "Sign in to see the latest details for your Market Walk order.",
			action:      "View my orders", link: site + "/orders", details: [][2]string{{"Order number", message.OrderNumber}}}, nil
	case "premium_expiry":
		expiry := time.Unix(message.ExpiresAt, 0).In(time.FixedZone("IST", 19800)).Format("2 January 2006 at 3:04 PM MST")
		return marketEmailContent{subject: "Your Market Walk Premium is ending soon", heading: "Keep your Premium benefits",
			description: "Your current plan ends on " + expiry + ". Sign in to choose a renewal plan.",
			action:      "View Premium", link: site + "/profile#premium"}, nil
	default:
		return marketEmailContent{}, errors.New("unknown customer email kind")
	}
}

func (c marketEmailContent) bodies() (string, string) {
	var text, body strings.Builder
	text.WriteString(c.heading + "\n\n" + c.description + "\n")
	body.WriteString(`<div lang="en" style="background:#f5f2e9;padding:24px 12px;color:#142e24;font-family:Arial,sans-serif"><div style="max-width:560px;margin:auto;background:white;border:1px solid #d8e4dc;border-radius:12px"><div style="padding:20px 24px;background:#14392b;color:#fffaf0;border-radius:11px 11px 0 0;font-weight:bold">The Market Walk</div><div style="padding:24px">`)
	body.WriteString(`<h1 style="font-family:Georgia,serif;margin-top:0">` + html.EscapeString(c.heading) + "</h1><p>" + html.EscapeString(c.description) + "</p>")
	for _, detail := range c.details {
		text.WriteString("\n" + detail[0] + ": " + detail[1])
		body.WriteString("<p><strong>" + html.EscapeString(detail[0]) + ":</strong> " + html.EscapeString(detail[1]) + "</p>")
	}
	if c.link != "" {
		text.WriteString("\n\n" + c.action + ": " + c.link)
		body.WriteString(`<p><a style="display:inline-block;padding:12px 16px;background:#14392b;border-radius:6px;color:white;text-decoration:none" href="` + html.EscapeString(c.link) + `">` + html.EscapeString(c.action) + "</a></p>")
	}
	if c.note != "" {
		text.WriteString("\n\n" + c.note)
		body.WriteString("<p><small>" + html.EscapeString(c.note) + "</small></p>")
	}
	body.WriteString("</div></div></div>")
	return text.String(), body.String()
}

func resendCustomerMailer(apiKey, from string, origin *url.URL, client *http.Client) func(context.Context, customerMail) error {
	if apiKey == "" || from == "" {
		return nil
	}
	return func(ctx context.Context, message customerMail) error {
		content, err := marketEmail(message, origin)
		if err != nil {
			return err
		}
		text, htmlBody := content.bodies()
		body, err := json.Marshal(map[string]any{
			"from": from, "to": []string{message.Email}, "subject": content.subject,
			"text": text, "html": htmlBody, "reply_to": "support@adityakr1108.tech",
		})
		if err != nil {
			return err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.resend.com/emails", bytes.NewReader(body))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+apiKey)
		if message.IdempotencyKey != "" {
			req.Header.Set("Idempotency-Key", message.IdempotencyKey)
		}
		response, err := client.Do(req)
		if err != nil {
			return errors.New("could not reach Resend")
		}
		defer response.Body.Close()
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			return fmt.Errorf("Resend returned HTTP %d", response.StatusCode)
		}
		return nil
	}
}
