from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0015_user_custom_risk_remark'),
    ]

    operations = [
        migrations.AddField(
            model_name='user',
            name='is_archived',
            field=models.BooleanField(
                default=False,
                help_text='Indicates whether this account has been moved to the dedicated Archived Users view.',
                verbose_name='Archived Account',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='archive_reason',
            field=models.CharField(
                blank=True,
                default='',
                help_text='Predefined administrative reason selected when archiving this account.',
                max_length=150,
                verbose_name='Archive Reason',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='archived_at',
            field=models.DateTimeField(
                blank=True,
                help_text='Timestamp when this account was archived.',
                null=True,
                verbose_name='Archived At',
            ),
        ),
    ]
