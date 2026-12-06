<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use PHPMailer\PHPMailer\Exception as MailException;
use PHPMailer\PHPMailer\PHPMailer;

/**
 * Sends email through PHPMailer (SMTP or PHP mail()) and owns the mail queue.
 *
 * Message bodies are wrapped in the active theme's email_template.html when
 * it exists (same placeholders as 1.x: {{email.subject}}, {{email.message}},
 * {{host.address}}, {{host.name}}, {{social.link.<name>}}), otherwise in the
 * built-in shared/templates/email.twig layout.
 */
final class Mailer
{
    public function __construct(private readonly Application $app)
    {
    }

    /** Send immediately. Throws on failure with a readable message. */
    public function send(string $to, string $subject, string $htmlMessage): void
    {
        $mail = $this->make();
        $mail->addAddress($to);
        $mail->Subject = $subject;
        $mail->Body = $this->wrap($subject, $htmlMessage, $to);
        $mail->AltBody = trim(html_entity_decode(strip_tags(str_replace(['<br>', '<br/>', '</p>'], "\n", $htmlMessage))));
        try {
            $mail->send();
        } catch (MailException $e) {
            throw new \RuntimeException('Email could not be sent: ' . $mail->ErrorInfo, 0, $e);
        }
    }

    /** Queue a message for background delivery. */
    public function queue(string $to, string $subject, string $htmlMessage): void
    {
        $this->app->db()->insert('mail_queue', [
            'recipient' => $to,
            'subject' => mb_substr($subject, 0, 255),
            'body' => $htmlMessage,
        ]);
    }

    /**
     * Deliver up to $limit queued messages over one SMTP connection.
     *
     * @return array{sent:int,failed:int}
     */
    public function processQueue(int $limit = 25): array
    {
        $db = $this->app->db();
        $rows = $db->all(
            "SELECT * FROM mail_queue WHERE status = 'pending' AND attempts < 3 ORDER BY id LIMIT ?",
            [$limit]
        );
        $result = ['sent' => 0, 'failed' => 0];
        if ($rows === []) {
            return $result;
        }
        $mail = $this->make();
        $mail->SMTPKeepAlive = true;
        foreach ($rows as $row) {
            try {
                $mail->clearAddresses();
                $mail->addAddress((string) $row['recipient']);
                $mail->Subject = (string) $row['subject'];
                $mail->Body = $this->wrap((string) $row['subject'], (string) $row['body'], (string) $row['recipient']);
                $mail->AltBody = trim(html_entity_decode(strip_tags((string) $row['body'])));
                $mail->send();
                $db->run("UPDATE mail_queue SET status = 'sent', sent_at = CURRENT_TIMESTAMP, attempts = attempts + 1 WHERE id = ?", [(int) $row['id']]);
                $result['sent']++;
            } catch (\Throwable $e) {
                $attempts = (int) $row['attempts'] + 1;
                $db->run(
                    'UPDATE mail_queue SET attempts = ?, status = ?, last_error = ? WHERE id = ?',
                    [$attempts, $attempts >= 3 ? 'failed' : 'pending', mb_substr($mail->ErrorInfo ?: $e->getMessage(), 0, 500), (int) $row['id']]
                );
                $result['failed']++;
            }
        }
        if ($mail->Mailer === 'smtp') {
            $mail->smtpClose();
        }
        return $result;
    }

    /** @return array<string, int> */
    public function queueCounts(): array
    {
        $out = ['pending' => 0, 'sent' => 0, 'failed' => 0];
        foreach ($this->app->db()->all('SELECT status, COUNT(*) AS c FROM mail_queue GROUP BY status') as $r) {
            $out[$r['status']] = (int) $r['c'];
        }
        return $out;
    }

    public function retryFailed(): int
    {
        return $this->app->db()->run("UPDATE mail_queue SET status = 'pending', attempts = 0 WHERE status = 'failed'")->rowCount();
    }

    public function purgeSent(int $days = 30): void
    {
        $this->app->db()->run("DELETE FROM mail_queue WHERE status = 'sent' AND sent_at < ?", [\App\Core\Database::ago($days * 86400)]);
    }

    private function make(): PHPMailer
    {
        $s = $this->app->settings();
        $mail = new PHPMailer(true);
        $mail->CharSet = PHPMailer::CHARSET_UTF8;
        $mail->isHTML(true);

        if ($s->get('mail.transport') === 'smtp' && $s->get('mail.smtp_host')) {
            $mail->isSMTP();
            $mail->Host = (string) $s->get('mail.smtp_host');
            $mail->Port = (int) $s->get('mail.smtp_port', 587);
            $mail->Timeout = 15;
            $user = (string) $s->get('mail.smtp_user');
            if ($user !== '') {
                $mail->SMTPAuth = true;
                $mail->Username = $user;
                $mail->Password = (string) $s->get('mail.smtp_pass');
            }
            $mail->SMTPSecure = match ($s->get('mail.smtp_encryption')) {
                'ssl' => PHPMailer::ENCRYPTION_SMTPS,
                'tls' => PHPMailer::ENCRYPTION_STARTTLS,
                default => '',
            };
            $mail->SMTPAutoTLS = $s->get('mail.smtp_encryption') !== 'none';
        } else {
            $mail->isMail();
        }

        $host = parse_url($this->app->url('/'), PHP_URL_HOST) ?: 'localhost';
        $from = (string) $s->get('mail.from_address') ?: 'no-reply@' . preg_replace('/^www\./', '', $host);
        $mail->setFrom($from, (string) ($s->get('mail.from_name') ?: $s->get('site.name')));
        return $mail;
    }

    private function wrap(string $subject, string $message, string $to): string
    {
        $themeFile = $this->app->path('themes/' . $this->app->view()->activeTheme() . '/email_template.html');
        if (is_file($themeFile)) {
            $html = (string) file_get_contents($themeFile);
            $e = fn (string $v) => htmlspecialchars($v, ENT_QUOTES, 'UTF-8');
            $replace = [
                '{{email.subject}}' => $e($subject),
                '{{email.to}}' => $e($to),
                '{{email.message}}' => nl2br($message, false),
                '{{host.address}}' => $e(rtrim($this->app->url('/'), '/')),
                '{{host.name}}' => $e((string) $this->app->setting('site.name')),
            ];
            foreach ((array) $this->app->setting('social.links', []) as $link) {
                if (is_array($link) && !empty($link['name'])) {
                    $replace['{{social.link.' . strtolower((string) $link['name']) . '}}'] = $e((string) ($link['url'] ?? ''));
                }
            }
            $html = strtr($html, $replace);
            // Remove placeholders for networks that are not configured.
            return (string) preg_replace('/\{\{social\.link\.[a-z0-9_-]+\}\}/i', '#', $html);
        }
        return $this->app->view()->renderCoreString('email.twig', [
            'subject' => $subject,
            'message' => $message,
            'to' => $to,
            'social_links' => (array) $this->app->setting('social.links', []),
        ]);
    }
}
