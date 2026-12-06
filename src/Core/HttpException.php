<?php

declare(strict_types=1);

namespace App\Core;

/**
 * Throw from anywhere to abort with an HTTP status. The message is safe to
 * show to the client (it is displayed in JSON errors and dashboard toasts).
 */
class HttpException extends \RuntimeException
{
    /** @param array<string, mixed> $errors field => message, for form validation */
    public function __construct(
        public readonly int $status,
        string $message = '',
        public readonly array $errors = [],
    ) {
        parent::__construct($message !== '' ? $message : self::defaultMessage($status), $status);
    }

    public static function notFound(string $message = 'Not found'): self
    {
        return new self(404, $message);
    }

    public static function forbidden(string $message = 'You do not have permission to do that'): self
    {
        return new self(403, $message);
    }

    public static function badRequest(string $message, array $errors = []): self
    {
        return new self(422, $message, $errors);
    }

    private static function defaultMessage(int $status): string
    {
        return match ($status) {
            400 => 'Bad request',
            401 => 'Please log in',
            403 => 'Forbidden',
            404 => 'Not found',
            405 => 'Method not allowed',
            419 => 'Your session expired. Reload the page and try again.',
            422 => 'Invalid input',
            429 => 'Too many attempts. Try again later.',
            default => 'Something went wrong',
        };
    }
}
