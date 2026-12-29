const getElementReference = (element) => {
  const id = element.id ? `#${element.id}` : ''
  const tag = element.tagName.toLowerCase()
  return `${tag}${id}`
}

export function auditAccessibility(root = document) {
  const findings = []

  const addFinding = (element, rule, severity, message) => {
    findings.push({
      rule,
      severity,
      page: root.location?.pathname || globalThis.location?.pathname || '/',
      element: getElementReference(element),
      message,
    })
  }

  root.querySelectorAll('img').forEach((image) => {
    if (!image.hasAttribute('alt')) {
      addFinding(
        image,
        'missing-image-alt',
        'serious',
        'Image is missing alternative text.'
      )
    }
  })

  root.querySelectorAll('input, select, textarea').forEach((control) => {
    if (
      control.type === 'hidden' ||
      control.hasAttribute('aria-label') ||
      control.hasAttribute('aria-labelledby')
    ) return

    const hasLabel =
      (control.id && root.querySelector(`label[for="${CSS.escape(control.id)}"]`)) ||
      control.closest('label')

    if (!hasLabel) {
      addFinding(
        control,
        'missing-form-label',
        'serious',
        'Form control does not have an accessible label.'
      )
    }
  })

  root.querySelectorAll('button, a').forEach((element) => {
    const name = (
      element.getAttribute('aria-label') ||
      element.getAttribute('title') ||
      element.textContent ||
      ''
    ).trim()

    if (!name && !element.querySelector('img[alt]')) {
      addFinding(
        element,
        'missing-interactive-name',
        'critical',
        'Interactive element does not have an accessible name.'
      )
    }
  })

  let previousLevel = 0

  root.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((heading) => {
    const level = Number(heading.tagName.slice(1))

    if (previousLevel && level > previousLevel + 1) {
      addFinding(
        heading,
        'heading-order',
        'moderate',
        `Heading level skipped from h${previousLevel} to h${level}.`
      )
    }

    previousLevel = level
  })

  const counts = findings.reduce((result, finding) => {
    result[finding.severity] = (result[finding.severity] || 0) + 1
    return result
  }, {})

  return {
    page: root.location?.pathname || globalThis.location?.pathname || '/',
    total: findings.length,
    counts,
    findings,
  }
}
